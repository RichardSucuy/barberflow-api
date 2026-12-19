import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guard/jwt-auth.guard';
import { AssistantService } from './assistant.service';
import { ConfirmProposalDto } from './dto/confirm-proposal.dto';
import { InterpretTextDto } from './dto/interpret-text.dto';
import type { UploadedAudioFile } from './utils/audio-validation.util';

@ApiTags('Assistant')
@ApiBearerAuth()
@Controller('assistant')
@UseGuards(JwtAuthGuard)
export class AssistantController {
  constructor(private readonly assistantService: AssistantService) {}

  @Get('quota')
  @ApiOperation({
    summary: 'Consultar el uso y saldo disponible de cuotas diarias del asistente sin consumir cuota',
  })
  @ApiResponse({
    status: 200,
    description:
      'Estado actual de cuotas diarias ({ audioUsed, audioLimit, audioRemaining, textUsed, textLimit, textRemaining })',
  })
  @ApiResponse({ status: 401, description: 'No autenticado' })
  getQuota(@Req() req) {
    return this.assistantService.getQuota(req.user.userId);
  }

  @Post('transcribe')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 4_500_000 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Transcribir audio (WebM o MP4, máx. 4 MB) a texto en español',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: 'Archivo de audio WebM o MP4 (16 bytes a 4 MB)',
        },
      },
    },
  })
  @ApiResponse({ status: 201, description: 'Texto transcrito ({ text })' })
  @ApiResponse({ status: 400, description: 'Archivo ausente, tamaño inválido o magic bytes inválidos' })
  @ApiResponse({ status: 401, description: 'No autenticado' })
  @ApiResponse({ status: 429, description: 'Cuota de audio excedida' })
  @ApiResponse({ status: 502, description: 'Respuesta inválida del proveedor de IA' })
  @ApiResponse({ status: 503, description: 'Proveedor de IA no disponible' })
  transcribe(@Req() req, @UploadedFile() file: UploadedAudioFile | undefined) {
    return this.assistantService.transcribe(req.user.userId, file);
  }

  @Post('interpret')
  @ApiOperation({
    summary:
      'Interpretar intención en español (propose_movements, summary o question) sin escribir en CashMovement',
  })
  @ApiResponse({ status: 201, description: 'Resultado estructurado del asistente' })
  @ApiResponse({ status: 400, description: 'Texto vacío o mayor a 1200 caracteres' })
  @ApiResponse({ status: 401, description: 'No autenticado' })
  @ApiResponse({ status: 429, description: 'Cuota de texto excedida' })
  @ApiResponse({ status: 502, description: 'Respuesta o esquema inválido del proveedor de IA' })
  @ApiResponse({ status: 503, description: 'Proveedor de IA no disponible' })
  interpret(@Req() req, @Body() dto: InterpretTextDto) {
    return this.assistantService.interpret(req.user.userId, dto);
  }

  @Post('proposals/:id/confirm')
  @ApiOperation({
    summary:
      'Confirmar de forma idempotente una propuesta PENDING e insertar los movimientos en CashMovement',
  })
  @ApiParam({ name: 'id', description: 'UUID de la propuesta del asistente' })
  @ApiResponse({ status: 201, description: 'Movimientos confirmados e insertados (o devueltos de forma idempotente si ya estaba DONE)' })
  @ApiResponse({ status: 400, description: 'Propuesta cancelada, expirada o movimientos inválidos' })
  @ApiResponse({ status: 401, description: 'No autenticado' })
  @ApiResponse({ status: 404, description: 'Propuesta no encontrada' })
  confirmProposal(
    @Req() req,
    @Param('id') id: string,
    @Body() dto: ConfirmProposalDto,
  ) {
    return this.assistantService.confirmProposal(req.user.userId, id, dto);
  }

  @Post('proposals/:id/cancel')
  @ApiOperation({ summary: 'Cancelar una propuesta PENDING del usuario' })
  @ApiParam({ name: 'id', description: 'UUID de la propuesta del asistente' })
  @ApiResponse({ status: 201, description: 'Propuesta cancelada' })
  @ApiResponse({ status: 400, description: 'La propuesta ya fue confirmada (DONE)' })
  @ApiResponse({ status: 401, description: 'No autenticado' })
  @ApiResponse({ status: 404, description: 'Propuesta no encontrada' })
  cancelProposal(@Req() req, @Param('id') id: string) {
    return this.assistantService.cancelProposal(req.user.userId, id);
  }
}
