import { Controller, Post, Get, UseGuards, Req, Param } from '@nestjs/common';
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