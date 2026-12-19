import { IsEnum, IsNumber, IsOptional, IsString, Min, Max, IsISO8601 } from 'class-validator';
import { MovementType } from '@prisma/client';

export const MAX_MOVEMENT_AMOUNT = 100000;

export class CreateMovementDto {
  @IsEnum(MovementType)
  type: MovementType;

  @IsNumber({ maxDecimalPlaces: 2 }) // Aseguramos precisión de moneda
  @Min(0.01)
  @Max(MAX_MOVEMENT_AMOUNT)
  amount: number;

  @IsISO8601() // Más estricto que IsDateString
  effectiveDate: string;

  @IsOptional()
  @IsString()
  description?: string;
}