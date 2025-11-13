import { Injectable } from '@nestjs/common';
import { IUserRepository } from './user.repository.interface';
import { DomainException, ValidationException } from './exception';
import { User } from './user.entity';
import { UserDomainService } from './user.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * UserFacade
 * 사용자 잔액 관련 트랜잭션 조율 담당.
 */
@Injectable()
export class UserFacade {
  constructor(
    private readonly prisma: PrismaService,
    private readonly userRepository: IUserRepository,
    private readonly userService: UserDomainService,
  ) {}

  async getUserBalance(userId: number): Promise<number> {
    const user = await this.userService.findOneOrFail(userId);
    return user.balance;
  }

  async oneChargeDoubleDeduct(userId: number, amount: number): Promise<User> {
    return this.prisma.runInTransaction(async () => {
      const user = await this.userService.findOneOrFail(userId);
      const chargedUser = await this.userService.chargeBalance(user.id, amount);
      const deductedUser = await this.userService.deductBalance(
        chargedUser.id,
        amount * 2,
      );
      return deductedUser;
    });
  }

  async chargeBalance(userId: number, amount: number): Promise<User> {
    return this.prisma.runInTransaction(async () => {
      const user = await this.userService.findOneOrFail(userId);
      const chargedUser = await this.userService.chargeBalance(user.id, amount);
      return chargedUser;
    });
  }

  async deductBalance(userId: number, amount: number): Promise<User> {
    return this.prisma.runInTransaction(async () => {
      const user = await this.userService.findOneOrFail(userId);
      user.deduct(amount);
      await this.userRepository.update(user);
      return user;
    });
  }
}
