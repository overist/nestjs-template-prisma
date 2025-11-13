import { Module } from '@nestjs/common';
import { UserModule } from './user/user.module';
import { GlobalPrismaModule } from './prisma/prisma.module';

@Module({
  imports: [GlobalPrismaModule, UserModule],
  controllers: [],
  providers: [],
})
export class AppModule {}
