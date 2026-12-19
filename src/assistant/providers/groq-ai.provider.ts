import {
  BadGatewayException,
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AiProvider,
  AssistantIntent,
  ProposedMovementIntent,
} from '../interfaces/ai-provider.interface';

const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
const GROQ_TIMEOUT_MS = 25000;
const MAX_TRANSCRIPTION_CHARS = 2000;
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const ALLOWED_GROQ_MODELS = [
  'openai/gpt-oss-20b',
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b',
] as const;

const DEFAULT_GROQ_MODEL = ALLOWED_GROQ_MODELS[0];

const BARBERFLOW_INTENT_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['operation', 'message', 'movements'],
  properties: {
    operation: {
      type: 'string',
      enum: ['propose_movements', 'summary', 'question'],
    },
    message: {
      type: 'string',
    },
    movements: {
      anyOf: [
        { type: 'null' },
        {
          type: 'array',
          minItems: 1,
          maxItems: 10,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'amount', 'description', 'effectiveDate'],
            properties: {
              type: {
                type: 'string',
                enum: ['INCOME', 'EXPENSE'],
              },
              amount: {
                anyOf: [{ type: 'number', exclusiveMinimum: 0 }, { type: 'null' }],
              },
              description: {
                type: 'string',
              },
              effectiveDate: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
              },
            },
          },
        },
      ],
    },
  },
} as const;

@Injectable()
export class GroqAiProvider implements AiProvider {
  constructor(private readonly config: ConfigService) {}

  private getApiKey(): string {
    const apiKey = this.config.get<string>('GROQ_API_KEY')?.trim();
    if (!apiKey) {
      throw new ServiceUnavailableException(
        'El proveedor de IA no está configurado (GROQ_API_KEY)',
      );
    }
    return apiKey;
  }

  private getModel(): string {
    const configured = this.config.get<string>('GROQ_ASSISTANT_MODEL')?.trim();
    if (
      configured &&
      (ALLOWED_GROQ_MODELS as readonly string[]).includes(configured)
    ) {
      return configured;
    }
    return DEFAULT_GROQ_MODEL;
  }

  private async executeFetch(url: string, init: RequestInit): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(GROQ_TIMEOUT_MS),
      });
    } catch {
      throw new ServiceUnavailableException(
        'El servicio de IA no está disponible temporalmente',
      );
    }

    if (response.status === 429) {
      throw new HttpException(
        'Límite de solicitudes del proveedor de IA excedido. Intenta nuevamente más tarde.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (response.status >= 500) {
      throw new ServiceUnavailableException(
        'El servicio de IA no está disponible temporalmente',
      );
    }

    if (!response.ok) {
      throw new BadGatewayException('Error al comunicarse con el proveedor de IA');
    }

    return response;
  }

  async transcribeAudio(
    buffer: Buffer,
    mimeType: string,
    filename: string,
  ): Promise<string> {
    const apiKey = this.getApiKey();

    const formData = new FormData();
    const blob = new Blob([new Uint8Array(buffer)], { type: mimeType });
    formData.append('file', blob, filename);
    formData.append('model', 'whisper-large-v3-turbo');
    formData.append('language', 'es');
    formData.append('response_format', 'json');

    const response = await this.executeFetch(
      `${GROQ_BASE_URL}/audio/transcriptions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        body: formData,
      },
    );

    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new BadGatewayException('Respuesta inválida del servicio de transcripción');
    }

    const rawText =
      typeof data === 'object' &&
      data !== null &&
      'text' in data &&
      typeof (data as { text?: unknown }).text === 'string'
        ? (data as { text: string }).text.trim()
        : '';

    if (!rawText || rawText.length > MAX_TRANSCRIPTION_CHARS) {
      throw new BadGatewayException(
        'La transcripción devolvió un texto vacío o fuera de límite',
      );
    }

    return rawText;
  }

  async interpretText(text: string, todayIso: string): Promise<AssistantIntent> {
    const apiKey = this.getApiKey();
    const model = this.getModel();

    const systemPrompt = [
      'Eres el asistente de interpretación estructurada de BarberFlow (barbería).',
      `La fecha actual de negocio (America/Guayaquil) es ${todayIso}.`,
      'Nunca calcules totales, porcentajes ni cierres de caja; solo clasifica la intención del usuario en una de 3 operaciones:',
      'NUNCA afirmes que un movimiento ya fue guardado, registrado o aplicado en caja; en propose_movements solo propones movimientos pendientes de confirmación del usuario.',
      'En v1 NO puedes editar movimientos, eliminar movimientos ni cerrar periodos. PROHIBIDO pedir IDs al usuario o fingir que puedes modificar registros existentes.',
      'Si el usuario pide editar o eliminar movimientos, responde SIEMPRE con operation: "question" y exactamente este mensaje: "Por ahora no puedo editar ni eliminar movimientos desde el chat; puedes hacerlo directamente en la pestaña Movimientos."',
      '1) propose_movements: cuando el usuario quiere registrar de 1 a 10 ingresos (INCOME) o gastos (EXPENSE). Expresiones como "hice $X", "gané $X" o "cobré $X" corresponden a un ingreso (INCOME). Si falta el monto usa null; si no menciona fecha usa null; description debe ser breve.',
      '2) summary: cuando pregunta cómo va la caja, cuánto lleva ganado o pide un resumen del periodo abierto.',
      '3) question: cuando faltan datos críticos, la solicitud es ambigua o pide acciones fuera de alcance v1 (editar, borrar, cerrar periodo, reportes históricos).',
      'PROHIBIDO mencionar nombres técnicos o en inglés (INCOME, EXPENSE, LOCAL_EXPENSE, ADVANCE, POCKET_LOAN) en el campo message dirigido al usuario; usa siempre español natural (ingreso, gasto del local, adelanto, préstamo de bolsillo).',
      'Responde siempre en español siguiendo estrictamente el esquema JSON.',
    ].join('\n');

    const response = await this.executeFetch(`${GROQ_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        tool_choice: 'none',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: text },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'barberflow_intent',
            strict: true,
            schema: BARBERFLOW_INTENT_JSON_SCHEMA,
          },
        },
      }),
    });

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new BadGatewayException('Respuesta JSON inválida del proveedor de IA');
    }

    const content =
      typeof body === 'object' &&
      body !== null &&
      'choices' in body &&
      Array.isArray((body as { choices?: unknown }).choices) &&
      typeof (body as { choices: Array<{ message?: { content?: unknown } }> })
        .choices[0]?.message?.content === 'string'
        ? (
            body as { choices: Array<{ message: { content: string } }> }
          ).choices[0].message.content
        : null;

    if (!content) {
      throw new BadGatewayException('El proveedor de IA no devolvió contenido estructurado');
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new BadGatewayException('El proveedor de IA devolvió JSON malformado');
    }

    return this.validateIntentPayload(parsed);
  }

  private validateIntentPayload(raw: unknown): AssistantIntent {
    if (typeof raw !== 'object' || raw === null) {
      throw new BadGatewayException('Esquema de intención inválido');
    }

    const obj = raw as Record<string, unknown>;
    const operation = obj.operation;
    const message = typeof obj.message === 'string' ? obj.message.trim() : '';

    if (operation === 'summary') {
      return {
        operation: 'summary',
        message: message || 'Resumen actual de la caja abierta.',
      };
    }

    if (operation === 'question') {
      return {
        operation: 'question',
        message:
          message ||
          '¿Podrías darme más detalles sobre el movimiento o consulta que deseas realizar?',
      };
    }

    if (operation === 'propose_movements') {
      if (
        !Array.isArray(obj.movements) ||
        obj.movements.length < 1 ||
        obj.movements.length > 10
      ) {
        throw new BadGatewayException(
          'propose_movements debe contener entre 1 y 10 movimientos',
        );
      }

      const movements: ProposedMovementIntent[] = obj.movements.map((item) => {
        if (typeof item !== 'object' || item === null) {
          throw new BadGatewayException('Movimiento propuesto inválido');
        }
        const entry = item as Record<string, unknown>;
        const type = entry.type;
        if (type !== 'INCOME' && type !== 'EXPENSE') {
          throw new BadGatewayException('Tipo de movimiento propuesto inválido');
        }

        const amount = entry.amount;
        if (
          amount !== null &&
          (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0)
        ) {
          throw new BadGatewayException('Monto de movimiento propuesto inválido');
        }

        const description =
          typeof entry.description === 'string' ? entry.description.trim() : '';

        const effectiveDate = entry.effectiveDate;
        if (
          effectiveDate !== null &&
          (typeof effectiveDate !== 'string' ||
            !DATE_ONLY_REGEX.test(effectiveDate))
        ) {
          throw new BadGatewayException('Fecha de movimiento propuesto inválida');
        }

        return {
          type,
          amount,
          description,
          effectiveDate,
        };
      });

      return {
        operation: 'propose_movements',
        movements,
        message: message || 'Revisa y confirma los movimientos propuestos.',
      };
    }

    throw new BadGatewayException('Operación no reconocida por el esquema del asistente');
  }
}
