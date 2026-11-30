import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { RuangSuaraController } from './ruang-suara.controller';
import { RuangSuaraService } from './ruang-suara.service';

@Module({
  imports: [AccessModule],
  controllers: [RuangSuaraController],
  providers: [RuangSuaraService],
})
export class RuangSuaraModule {}
