export const AI_PROVIDER = 'AI_PROVIDER';

export type AssistantMovementIntentType = 'INCOME' | 'EXPENSE';

export interface ProposedMovementIntent {
  type: AssistantMovementIntentType;
  amount: number | null;
  description: string;
  effectiveDate: string | null;
}

export type AssistantIntent =
  | {
      operation: 'propose_movements';
      movements: ProposedMovementIntent[];
      message: string;
    }
  | {
      operation: 'summary';
      message: string;
    }
  | {
      operation: 'question';
      message: string;
    };

export interface AiProvider {
  transcribeAudio(
    buffer: Buffer,
    mimeType: string,
    filename: string,
  ): Promise<string>;

  interpretText(text: string, todayIso: string): Promise<AssistantIntent>;
}
