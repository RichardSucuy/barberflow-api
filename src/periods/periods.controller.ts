import { Controller, Post, Get, UseGuards, Req, Param, Query } from '@nestjs/common';
import { PeriodsService } from './periods.service';
import { JwtAuthGuard } from '../auth/guard/jwt-auth.guard';
import { GetClosedPeriodsQueryDto } from './dto/get-closed-periods-query.dto';

@Controller('periods')
@UseGuards(JwtAuthGuard)
export class PeriodsController {
  constructor(private readonly periodsService: PeriodsService) {}

  @Get('current')
  getOrCreateOpenPeriod(@Req() req) {
    return this.periodsService.getOrCreateOpenPeriod(req.user.userId);
  }

  @Get('closed')
  getClosedPeriods(@Req() req, @Query() query: GetClosedPeriodsQueryDto) {
    return this.periodsService.findClosedByUser(
      req.user.userId,
      query.page,
      query.limit,
    );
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
  findById(@Req() req, @Param('periodId') periodId: string) {
    return this.periodsService.findById(req.user.userId, periodId);
  }
}
