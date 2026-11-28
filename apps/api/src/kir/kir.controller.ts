import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PageAccessGuard, RequiresPage } from '../auth/page-access.guard';
import { KirService } from './kir.service';

@Controller('kir')
@UseGuards(JwtAuthGuard, PageAccessGuard)
@RequiresPage('kir')
export class KirController {
  constructor(private readonly service: KirService) {}

  @Get('pendekatan') pendekatan(@Req() req: any) { return this.service.daftarPendekatan(req.user); }
  @Post('pendekatan') buatPendekatan(@Body() body: any, @Req() req: any) { return this.service.buatPendekatan(body, req.user); }
  @Patch('pendekatan/:kode') ubahPendekatan(@Param('kode') kode: string, @Body() body: any, @Req() req: any) { return this.service.ubahPendekatan(kode, body, req.user); }
  @Get('jenis') jenis(@Req() req: any) { return this.service.daftarJenis(req.user); }
  @Post('jenis') buatJenis(@Body() body: any, @Req() req: any) { return this.service.buatJenis(body, req.user); }
  @Patch('jenis/:id') ubahJenis(@Param('id') id: string, @Body() body: any, @Req() req: any) { return this.service.ubahJenis(id, body, req.user); }
  @Get('rubrik') rubrik(@Query('jenis_id') jenisId: string) { return this.service.rubrik(undefined, jenisId); }
  @Get('rubrik/riwayat') riwayat(@Query('jenis_id') jenisId: string) { return this.service.riwayatRubrik(jenisId); }
  @Get('rubrik/:id') rubrikVersi(@Param('id') id: string) { return this.service.rubrik(id); }
  @Post('rubrik') simpanRubrik(@Body() body: any, @Req() req: any) { return this.service.simpanRubrik(body, req.user); }
  @Patch('rubrik/:id/aktifkan') aktifkanRubrik(@Param('id') id: string, @Req() req: any) { return this.service.aktifkanRubrik(id, req.user); }
  @Get('penguji') penguji(@Req() req: any) { return this.service.daftarPenguji(req.user); }
  @Get('penguji/kandidat') kandidat(@Req() req: any) { return this.service.kandidatPenguji(req.user); }
  @Post('penguji') tambahPenguji(@Body() body: any, @Req() req: any) { return this.service.tambahPenguji(body, req.user); }
  @Delete('penguji/:id') hapusPenguji(@Param('id') id: string, @Req() req: any) { return this.service.hapusPenguji(id, req.user); }
  @Get('siswa') siswa() { return this.service.siswa(); }
  @Get('penilaian') list(@Query() query: any, @Req() req: any) { return this.service.list(query, req.user); }
  @Get('penilaian/:id') detail(@Param('id') id: string, @Req() req: any) { return this.service.detail(id, req.user); }
  @Post('penilaian/impor') impor(@Body() body: any, @Req() req: any) { return this.service.impor(body, req.user); }
  @Post('penilaian') create(@Body() body: any, @Req() req: any) { return this.service.create(body, req.user); }
  @Patch('penilaian/:id') update(@Param('id') id: string, @Body() body: any, @Req() req: any) { return this.service.update(id, body, req.user); }
  @Delete('penilaian/:id') remove(@Param('id') id: string, @Req() req: any) { return this.service.remove(id, req.user); }
}
