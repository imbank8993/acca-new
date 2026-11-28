import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PageAccessGuard, RequiresPage } from '../auth/page-access.guard';
import { KirService } from './kir.service';

@Controller('kir')
@UseGuards(JwtAuthGuard, PageAccessGuard)
@RequiresPage('kir')
export class KirController {
  constructor(private readonly service: KirService) {}

  @Get('rubrik') rubrik() { return this.service.rubrik(); }
  @Get('rubrik/riwayat') riwayat() { return this.service.riwayatRubrik(); }
  @Get('rubrik/:id') rubrikVersi(@Param('id') id: string) { return this.service.rubrik(id); }
  @Post('rubrik') simpanRubrik(@Body() body: any, @Req() req: any) { return this.service.simpanRubrik(body, req.user); }
  @Patch('rubrik/:id/aktifkan') aktifkanRubrik(@Param('id') id: string, @Req() req: any) { return this.service.aktifkanRubrik(id, req.user); }
  @Get('opsi') opsi() { return this.service.opsi(); }
  @Get('siswa') siswa(@Query() query: any) { return this.service.siswa(query); }
  @Get('penilaian') list(@Query() query: any, @Req() req: any) { return this.service.list(query, req.user); }
  @Get('penilaian/:id') detail(@Param('id') id: string, @Req() req: any) { return this.service.detail(id, req.user); }
  @Post('penilaian') create(@Body() body: any, @Req() req: any) { return this.service.create(body, req.user); }
  @Patch('penilaian/:id') update(@Param('id') id: string, @Body() body: any, @Req() req: any) { return this.service.update(id, body, req.user); }
  @Delete('penilaian/:id') remove(@Param('id') id: string, @Req() req: any) { return this.service.remove(id, req.user); }
}
