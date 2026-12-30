import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { MeService } from './me.service';
import { CurrentUser, AuthUser, Permissions } from '../common/decorators';

/** All /me/* list endpoints return { data: [...] } consistently. */
@ApiTags('me')
@ApiBearerAuth()
@Permissions('me.read')
@Controller('me')
export class MeController {
  constructor(private readonly me: MeService) {}

  @Get('children') children(@CurrentUser() u: AuthUser) { return this.me.children(u); }
  @Get('profile') profile(@CurrentUser() u: AuthUser) { return this.me.profile(u); }
  @Get('attendance') attendance(@CurrentUser() u: AuthUser, @Query('studentId') s?: string) { return this.me.attendance(u, s); }
  @Get('timetable') timetable(@CurrentUser() u: AuthUser, @Query('studentId') s?: string) { return this.me.timetable(u, s); }
  @Get('homework') homework(@CurrentUser() u: AuthUser, @Query('studentId') s?: string) { return this.me.homework(u, s); }
  @Get('assignments') assignments(@CurrentUser() u: AuthUser, @Query('studentId') s?: string) { return this.me.assignments(u, s); }
  @Get('announcements') announcements(@CurrentUser() u: AuthUser, @Query('studentId') s?: string) { return this.me.announcements(u, s); }
  @Get('results') results(@CurrentUser() u: AuthUser, @Query('studentId') s?: string) { return this.me.results(u, s); }
  @Get('fees') fees(@CurrentUser() u: AuthUser, @Query('studentId') s?: string) { return this.me.fees(u, s); }
  @Get('notifications') notifications(@CurrentUser() u: AuthUser) { return this.me.notifications(u); }
  @Get('leave-requests') leaveRequests(@CurrentUser() u: AuthUser, @Query('studentId') s?: string) { return this.me.leaveRequests(u, s); }

  @Post('leave-requests')
  createLeave(@CurrentUser() u: AuthUser, @Body() body: never) { return this.me.createLeaveRequest(u, body); }

  @Post('push-token')
  pushToken(@CurrentUser() u: AuthUser, @Body() body: { token: string; platform?: string }) {
    return this.me.savePushToken(u, body);
  }
}
