import { Module } from '@nestjs/common';
import { PeriodsModule } from '../periods/periods.module';
import { AssistantController } from './assistant.controller';
import { AssistantQuotaService } from './assistant-quota.service';
import { AssistantService } from './assistant.service';
import { AI_PROVIDER } from './interfaces/ai-provider.interface';
import { GroqAiProvider } from './providers/groq-ai.provider';

@Module({
  imports: [PeriodsModule],
  controllers: [AssistantController],
  providers: [
    AssistantService,
    AssistantQuotaService,
    {
      provide: AI_PROVIDER,
      useClass: GroqAiProvider,
    },
  ],
})
export class AssistantModule {}
