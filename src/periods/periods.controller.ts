import { Controller, Post, Get, UseGuards, Req, Param, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { PeriodsService } from './periods.service';
import { JwtAuthGuard } from '../auth/guard/jwt-auth.guard';
import { GetClosedPeriodsQueryDto } from './dto/get-closed-periods-query.dto';

@ApiTags('Periods')
@ApiBearerAuth()
@Controller('periods')
@UseGuards(JwtAuthGuard)
export class PeriodsController {
  constructor(private readonly periodsService: PeriodsService) {}

  @Get('current')
  @ApiOperation({ summary: 'Obtener o abrir automáticamente el periodo OPEN actual' })
  @ApiResponse({ status: 200, description: 'Periodo abierto del usuario' })
  @ApiResponse({ status: 401, description: 'No autenticado' })
  getOrCreateOpenPeriod(@Req() req) {
    return this.periodsService.getOrCreateOpenPeriod(req.user.userId);
  }

  @Get('closed')
  @ApiOperation({ summary: 'Listar periodos cerrados paginados con sus totales 50/50' })
  @ApiResponse({ status: 200, description: 'Listado paginado de periodos cerrados' })
  @ApiResponse({ status: 400, description: 'Parámetros de paginación inválidos' })
  @ApiResponse({ status: 401, description: 'No autenticado' })
  getClosedPeriods(@Req() req, @Query() query: GetClosedPeriodsQueryDto) {
    return this.periodsService.findClosedByUser(
      req.user.userId,
      query.page,
      query.limit,
    );
  }

  @Post(':periodId/close')
  @ApiOperation({ summary: 'Cerrar un periodo OPEN y persistir el snapshot financiero 50/50' })
  @ApiParam({ name: 'periodId', description: 'UUID del periodo a cerrar' })
  @ApiResponse({ status: 201, description: 'Periodo cerrado con resumen financiero' })
  @ApiResponse({ status: 400, description: 'El periodo ya está cerrado' })
  @ApiResponse({ status: 401, description: 'No autenticado' })
  @ApiResponse({ status: 403, description: 'No autorizado sobre este periodo' })
  @ApiResponse({ status: 404, description: 'Periodo no encontrado' })
  closePeriod(@Req() req, @Param('periodId') periodId: string) {
    return this.periodsService.closePeriod(req.user.userId, periodId);
  }

  @Get()
  @ApiOperation({ summary: 'Listar todos los periodos del usuario autenticado' })
  @ApiResponse({ status: 200, description: 'Lista de periodos ordenados por creación desc' })
  @ApiResponse({ status: 401, description: 'No autenticado' })
  findByUser(@Req() req) {
    return this.periodsService.findByUser(req.user.userId);
  }

  @Get(':periodId')
  @ApiOperation({ summary: 'Obtener detalle de un periodo con movimientos activos y totales' })
  @ApiParam({ name: 'periodId', description: 'UUID del periodo' })
  @ApiResponse({ status: 200, description: 'Detalle del periodo y resumen financiero' })
  @ApiResponse({ status: 401, description: 'No autenticado' })
  @ApiResponse({ status: 404, description: 'Periodo no encontrado' })
  findById(@Req() req, @Param('periodId') periodId: string) {
    return this.periodsService.findById(req.user.userId, periodId);
  }
}
