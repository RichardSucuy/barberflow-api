import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class InterpretTextDto {
  @ApiProperty({
    example: 'Registrame un corte de 15 dólares y un gasto de 3 dólares en cuchillas',
    maxLength: 1200,
    description: 'Texto libre o transcripción en español a interpretar',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1200)
  text: string;
}
