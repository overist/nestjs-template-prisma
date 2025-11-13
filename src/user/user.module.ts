import { Module } from '@nestjs/common';
import { UserDomainService } from './user.service';
import { UserController } from './user.controller';
import { UserRepository } from './user.repository';
import { IUserRepository } from './user.repository.interface';
import { UserFacade } from './user.facade';

@Module({
  controllers: [UserController],
  providers: [
    UserDomainService,
    UserFacade,
    {
      provide: IUserRepository,
      useClass: UserRepository,
    },
  ],
  exports: [],
})
export class UserModule {}
