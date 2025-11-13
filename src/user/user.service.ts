import { Injectable } from '@nestjs/common';
import { IUserRepository } from './user.repository.interface';
import { DomainException, ValidationException } from './exception';
import { User } from './user.entity';

/**
 * UserDomainService
 * 사용자 잔액 관련 핵심 규칙 담당.
 */
@Injectable()
export class UserDomainService {
  constructor(private readonly userRepository: IUserRepository) {}

  /**
   * 사용자 조회 (없으면 예외)
   */
  async findOneOrFail(userId: number): Promise<User> {
    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new ValidationException('사용자를 찾을 수 없습니다');
    }
    return user;
  }

  /**
   * 유저 잔액 조회
   */
  async getBalance(userId: number): Promise<number> {
    const user = await this.findOneOrFail(userId);
    return user.balance;
  }

  /**
   * 잔액 충전 처리
   */
  async chargeBalance(userId: number, amount: number): Promise<User> {
    const user = await this.findOneOrFail(userId);
    user.charge(amount);
    await this.userRepository.update(user);
    return user;
  }

  /**
   * 잔액 차감 처리
   */
  async deductBalance(userId: number, amount: number): Promise<User> {
    const user = await this.findOneOrFail(userId);
    user.deduct(amount);
    await this.userRepository.update(user);
    return user;
  }
}
