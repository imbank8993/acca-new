import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { KirController } from './kir.controller';
import { KirService } from './kir.service';

@Module({ imports: [AccessModule], controllers: [KirController], providers: [KirService] })
export class KirModule {}
