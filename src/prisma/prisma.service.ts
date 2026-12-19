import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly pool: Pool;

  constructor(configService: ConfigService) {
    // 1. Obtenemos la URL de forma segura desde el ConfigService
    const connectionString = configService.get<string>('DATABASE_URL');

    // 2. Creamos el pool de conexiones (esto es lo que da escalabilidad)
    const pool = new Pool({ connectionString });
    
    // 3. Configuramos el adaptador de Prisma 7
    const adapter = new PrismaPg(pool);

    // 4. Pasamos el adaptador a la clase base
    super({ adapter });
    this.pool = pool;
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
    await this.pool.end();
  }
}
