import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResourcesService } from './resources.service';
import { CurrentUser, AuthUser } from '../common/decorators';

/**
 * Generic CRUD for every contract resource. Registered LAST in AppModule so
 * specific workflow controllers (auth, me, dashboard, payments, ...) win
 * route matching. Permission (<resource>.<action>) + school scoping are
 * enforced in ResourcesService.
 */
@ApiTags('resources')
@ApiBearerAuth()
@Controller()
export class ResourcesController {
  constructor(private readonly resources: ResourcesService) {}

  @Get(':resource')
  list(@CurrentUser() user: AuthUser, @Param('resource') resource: string, @Query() query: Record<string, unknown>) {
    return this.resources.list(user, resource, query);
  }
  @Get(':resource/:id')
  get(@CurrentUser() user: AuthUser, @Param('resource') resource: string, @Param('id') id: string) {
    return this.resources.get(user, resource, id);
  }
  @Post(':resource')
  create(@CurrentUser() user: AuthUser, @Param('resource') resource: string, @Body() body: Record<string, unknown>) {
    return this.resources.create(user, resource, body);
  }
  @Patch(':resource/:id')
  update(@CurrentUser() user: AuthUser, @Param('resource') resource: string, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.resources.update(user, resource, id, body);
  }
  @Delete(':resource/:id')
  remove(@CurrentUser() user: AuthUser, @Param('resource') resource: string, @Param('id') id: string) {
    return this.resources.remove(user, resource, id);
  }
}
