import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RuangSuaraService, UserRuangSuara } from './ruang-suara.service';

/**
 * Ruang Suara — topik & komentar anonim.
 * Respons tidak pernah memuat user_id maupun kunci peserta; jangan menambahkan
 * pencatatan user + rute ini ke audit log atau log aplikasi.
 */
@ApiTags('Ruang Suara')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('ruang-suara')
export class RuangSuaraController {
  constructor(private readonly service: RuangSuaraService) {}

  private user(req: any): UserRuangSuara {
    if (!req.user || req.user.id === undefined || req.user.id === null) {
      throw new UnauthorizedException('Pengguna tidak terautentikasi');
    }
    return req.user;
  }

  @Get('saya')
  @Header('Cache-Control', 'private, no-store')
  async saya(@Req() req: any) {
    return { success: true, data: await this.service.infoSaya(this.user(req)) };
  }

  @Get('topik')
  @Header('Cache-Control', 'private, no-store')
  async daftarTopik(
    @Req() req: any,
    @Query('urut') urut?: string,
    @Query('halaman') halaman?: string,
    @Query('q') q?: string,
  ) {
    return { success: true, ...(await this.service.daftarTopik(this.user(req), { urut, halaman, q })) };
  }

  @Post('topik')
  async buatTopik(@Req() req: any, @Body() body: any) {
    return { success: true, data: await this.service.buatTopik(this.user(req), body) };
  }

  @Get('topik/:id')
  @Header('Cache-Control', 'private, no-store')
  async detailTopik(@Req() req: any, @Param('id') id: string) {
    return { success: true, data: await this.service.detailTopik(this.user(req), id) };
  }

  @Patch('topik/:id')
  async ubahTopik(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    return { success: true, data: await this.service.ubahTopik(this.user(req), id, body) };
  }

  @Delete('topik/:id')
  async hapusTopik(@Req() req: any, @Param('id') id: string) {
    return { success: true, data: await this.service.hapusTopik(this.user(req), id) };
  }

  @Get('topik/:id/komentar')
  @Header('Cache-Control', 'private, no-store')
  async daftarKomentar(@Req() req: any, @Param('id') id: string, @Query('cursor') cursor?: string) {
    return { success: true, ...(await this.service.daftarKomentar(this.user(req), id, { cursor })) };
  }

  @Post('topik/:id/komentar')
  async buatKomentar(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    return { success: true, data: await this.service.buatKomentar(this.user(req), id, body) };
  }

  @Put('topik/:id/suka')
  async sukaTopik(@Req() req: any, @Param('id') id: string) {
    return { success: true, data: await this.service.setSukaTopik(this.user(req), id, true) };
  }

  @Delete('topik/:id/suka')
  async batalSukaTopik(@Req() req: any, @Param('id') id: string) {
    return { success: true, data: await this.service.setSukaTopik(this.user(req), id, false) };
  }

  @Put('topik/:id/semat')
  async semat(@Req() req: any, @Param('id') id: string) {
    return { success: true, data: await this.service.setSemat(this.user(req), id, true) };
  }

  @Delete('topik/:id/semat')
  async lepasSemat(@Req() req: any, @Param('id') id: string) {
    return { success: true, data: await this.service.setSemat(this.user(req), id, false) };
  }

  @Get('komentar/:id/balasan')
  @Header('Cache-Control', 'private, no-store')
  async daftarBalasan(@Req() req: any, @Param('id') id: string, @Query('cursor') cursor?: string) {
    return { success: true, ...(await this.service.daftarBalasan(this.user(req), id, { cursor })) };
  }

  @Patch('komentar/:id')
  async ubahKomentar(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    return { success: true, data: await this.service.ubahKomentar(this.user(req), id, body) };
  }

  @Delete('komentar/:id')
  async hapusKomentar(@Req() req: any, @Param('id') id: string) {
    return { success: true, data: await this.service.hapusKomentar(this.user(req), id) };
  }

  @Put('komentar/:id/suka')
  async sukaKomentar(@Req() req: any, @Param('id') id: string) {
    return { success: true, data: await this.service.setSukaKomentar(this.user(req), id, true) };
  }

  @Delete('komentar/:id/suka')
  async batalSukaKomentar(@Req() req: any, @Param('id') id: string) {
    return { success: true, data: await this.service.setSukaKomentar(this.user(req), id, false) };
  }

  @Get('notifikasi')
  @Header('Cache-Control', 'private, no-store')
  async daftarNotifikasi(@Req() req: any) {
    return { success: true, data: await this.service.daftarNotifikasi(this.user(req)) };
  }

  @Get('notifikasi/jumlah')
  @Header('Cache-Control', 'private, no-store')
  async jumlahNotifikasi(@Req() req: any) {
    return { success: true, data: await this.service.jumlahNotifikasi(this.user(req)) };
  }

  @Post('notifikasi/baca')
  async bacaNotifikasi(@Req() req: any, @Body() body: any) {
    return { success: true, data: await this.service.tandaiNotifikasi(this.user(req), body) };
  }

  @Post('laporan')
  async lapor(@Req() req: any, @Body() body: any) {
    return { success: true, data: await this.service.lapor(this.user(req), body) };
  }

  @Get('moderasi')
  @Header('Cache-Control', 'private, no-store')
  async antrean(@Req() req: any) {
    return { success: true, data: await this.service.antreanModerasi(this.user(req)) };
  }

  @Delete('moderasi/:jenis/:id')
  async hapusModerator(@Req() req: any, @Param('jenis') jenis: string, @Param('id') id: string) {
    return { success: true, data: await this.service.hapusModerator(this.user(req), jenis, id) };
  }

  @Patch('moderasi/:jenis/:id')
  async putuskan(@Req() req: any, @Param('jenis') jenis: string, @Param('id') id: string, @Body() body: any) {
    return { success: true, data: await this.service.putuskan(this.user(req), jenis, id, body) };
  }
}
