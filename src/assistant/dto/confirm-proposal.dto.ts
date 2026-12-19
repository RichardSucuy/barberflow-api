import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import { CreateMovementDto } from '../../movements/dto/create-movement.dto';

export class ConfirmProposalDto {
  @ApiPropertyOptional({
    type: [CreateMovementDto],
    minItems: 1,
    maxItems: 10,
    description:
      'Lista opcional de movimientos editados por el usuario antes de confirmar (1 a 10 ítems). Si se omite, se usa el payload guardado en la propuesta.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => CreateMovementDto)
  movements?: CreateMovementDto[];
}
