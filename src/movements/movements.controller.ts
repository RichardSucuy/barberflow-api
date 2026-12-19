import {
  Controller,
  Post,
  Get,
  Patch,
  Delete,
  Body,
  UseGuards,
  Req,
  Param,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { MovementsService } from './movements.service';
import { CreateMovementDto } from './dto/create-movement.dto';
import { UpdateMovementDto } from './dto/update-movement.dto';
import { JwtAuthGuard } from '../auth/guard/jwt-auth.guard';

@ApiTags('Movements')
@ApiBearerAuth()
@Controller('movements')
@UseGuards(JwtAuthGuard)
export class MovementsController {
  constructor(private readonly movementsService: MovementsService) {}

  @Post()
  @ApiOperation({ summary: 'Registrar un movimiento de caja en el periodo OPEN actual' })
  @ApiResponse({ status: 201, description: 'Movimiento creado correctamente' })
  @ApiResponse({ status: 400, description: 'Datos inválidos o monto fuera de rango' })
  @ApiResponse({ status: 401, description: 'No autenticado' })
  create(@Req() req, @Body() dto: CreateMovementDto) {
    return this.movementsService.create(req.user.userId, dto);
  }

  // Debe ir ANTES de :id y period/:periodId
  @Get('current-period')
  @ApiOperation({ summary: 'Listar movimientos activos del periodo OPEN actual' })
  @ApiResponse({ status: 200, description: 'Lista de movimientos del periodo abierto' })
  @ApiResponse({ status: 401, description: 'No autenticado' })
  findCurrentPeriod(@Req() req) {
    return this.movementsService.findByCurrentPeriod(req.user.userId);
  }

  @Get('period/:periodId')
  @ApiOperation({ summary: 'Listar movimientos activos de un periodo específico del usuario' })
  @ApiParam({ name: 'periodId', description: 'UUID del periodo' })
  @ApiResponse({ status: 200, description: 'Lista de movimientos del periodo' })
  @ApiResponse({ status: 401, description: 'No autenticado' })
  @ApiResponse({ status: 404, description: 'Periodo no encontrado' })
  findByPeriod(@Req() req, @Param('periodId') periodId: string) {
    return this.movementsService.findByPeriod(req.user.userId, periodId);
  }

  @Get()
  @ApiOperation({ summary: 'Listar todos los movimientos activos del usuario autenticado' })
  @ApiResponse({ status: 200, description: 'Lista de movimientos del usuario' })
  @ApiResponse({ status: 401, description: 'No autenticado' })
  findByUser(@Req() req) {
    return this.movementsService.findByUser(req.user.userId);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Editar un movimiento activo dentro de un periodo OPEN' })
  @ApiParam({ name: 'id', description: 'UUID del movimiento' })
  @ApiResponse({ status: 200, description: 'Movimiento actualizado correctamente' })
  @ApiResponse({ status: 400, description: 'Body vacío, validación fallida o periodo CLOSED' })
  @ApiResponse({ status: 401, description: 'No autenticado' })
  @ApiResponse({ status: 404, description: 'Movimiento no encontrado o ya eliminado' })
  update(@Req() req, @Param('id') id: string, @Body() dto: UpdateMovementDto) {
    return this.movementsService.update(req.user.userId, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Eliminar lógicamente (soft delete) un movimiento de un periodo OPEN' })
  @ApiParam({ name: 'id', description: 'UUID del movimiento' })
  @ApiResponse({ status: 200, description: 'Movimiento eliminado lógicamente (deletedAt registrado)' })
  @ApiResponse({ status: 400, description: 'No se puede eliminar un movimiento de un periodo CLOSED' })
  @ApiResponse({ status: 401, description: 'No autenticado' })
  @ApiResponse({ status: 404, description: 'Movimiento no encontrado o ya eliminado' })
  remove(@Req() req, @Param('id') id: string) {
    return this.movementsService.remove(req.user.userId, id);
  }
}
