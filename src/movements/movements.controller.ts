import { Controller, Post, Get, Body, UseGuards, Req, Param } from '@nestjs/common';
import { MovementsService } from './movements.service';
import { CreateMovementDto } from './dto/create-movement.dto';
import { JwtAuthGuard } from '../auth/guard/jwt-auth.guard';

@Controller('movements')
@UseGuards(JwtAuthGuard)
export class MovementsController {
  constructor(private readonly movementsService: MovementsService) {}

  @Post()
  create(@Req() req, @Body() dto: CreateMovementDto) {
    return this.movementsService.create(req.user.userId, dto);
  }

  // ✨ NUEVO: debe ir ANTES de :periodId
  @Get('current-period')
  findCurrentPeriod(@Req() req) {
    return this.movementsService.findByCurrentPeriod(req.user.userId);
  }

  @Get('period/:periodId')
  findByPeriod(@Req() req, @Param('periodId') periodId: string) {
    return this.movementsService.findByPeriod(req.user.userId, periodId);
  }


  @Get()
  findByUser(@Req() req) {
    return this.movementsService.findByUser(req.user.userId);
  }

}