import { IsEnum, IsNumber, IsDateString, IsOptional, IsString, Min, IsISO8601 } from 'class-validator';
import { MovementType } from '@prisma/client';

export class CreateMovementDto {
  @IsEnum(MovementType)
  type: MovementType;

  @IsNumber({ maxDecimalPlaces: 2 }) // Aseguramos precisión de moneda
  @Min(0.01)
  amount: number;

  @IsISO8601() // Más estricto que IsDateString
  effectiveDate: string;

  @IsOptional()
  @IsString()
  description?: string;
}