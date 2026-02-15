import { Controller, Post, Get, UseGuards, Req, Param, Query } from '@nestjs/common';
import { PeriodsService } from './periods.service';
import { JwtAuthGuard } from '../auth/guard/jwt-auth.guard';

@Controller('periods')
@UseGuards(JwtAuthGuard)
export class PeriodsController {
  constructor(private readonly periodsService: PeriodsService) {}

  @Get('current')
  getOrCreateOpenPeriod(@Req() req) {
    return this.periodsService.getOrCreateOpenPeriod(req.user.userId);
  }

  // ✨ NUEVO: Endpoint para periodos cerrados
  @Get('closed')
  getClosedPeriods(
    @Req() req,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const pageNum = page ? parseInt(page, 10) : 1;
    const limitNum = limit ? parseInt(limit, 10) : 10;
    
    return this.periodsService.findClosedByUser(req.user.userId, pageNum, limitNum);
  }

  @Post(':periodId/close')
  closePeriod(@Req() req, @Param('periodId') periodId: string) {
    return this.periodsService.closePeriod(req.user.userId, periodId);
  }

  @Get()
  findByUser(@Req() req) {
    return this.periodsService.findByUser(req.user.userId);
  }

  @Get(':periodId')
  findById(@Param('periodId') periodId: string) {
    return this.periodsService.findById(periodId);
  }
}
