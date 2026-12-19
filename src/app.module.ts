import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { MovementsModule } from './movements/movements.module';
import { PeriodsModule } from './periods/periods.module';
import { AssistantModule } from './assistant/assistant.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: process.env.NODE_ENV === 'test' ? '.env.test' : '.env',
    }),
    PrismaModule, 
    AuthModule, 
    MovementsModule, 
    PeriodsModule,
    AssistantModule
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
 