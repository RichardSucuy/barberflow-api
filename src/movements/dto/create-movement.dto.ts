import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsNumber, IsOptional, IsString, Min, Max, IsISO8601 } from 'class-validator';
import { MovementType } from '@prisma/client';

export const MAX_MOVEMENT_AMOUNT = 100000;

export class CreateMovementDto {
  @ApiProperty({
    enum: MovementType,
    example: MovementType.INCOME,
    description: 'Tipo de movimiento de caja',
  })
  @IsEnum(MovementType)
  type: MovementType;

  @ApiProperty({
    example: 15.5,
    minimum: 0.01,
    maximum: MAX_MOVEMENT_AMOUNT,
    description: 'Monto monetario con hasta 2 decimales',
  })
  @IsNumber({ maxDecimalPlaces: 2 }) // Aseguramos precisión de moneda
  @Min(0.01)
  @Max(MAX_MOVEMENT_AMOUNT)
  amount: number;

  @ApiProperty({
    example: '2026-12-18',
    description: 'Fecha efectiva en formato YYYY-MM-DD (America/Guayaquil) o ISO 8601 completo',
  })
  @IsISO8601() // Más estricto que IsDateString
  effectiveDate: string;

  @ApiPropertyOptional({
    example: 'Corte degradado + barba',
    description: 'Descripción opcional del movimiento',
  })
  @IsOptional()
  @IsString()
  description?: string;
}
