import { DomainException } from './exception';

export class User {
  constructor(
    public readonly id: number,
    public balance: number,
    public readonly createdAt: Date,
    public updatedAt: Date,
  ) {
    this.validateBalance();
  }

  private validateBalance(): void {
    if (this.balance < 0) {
      throw new DomainException('잔액은 0 이상이어야 합니다');
    }
  }

  /**
   * 잔액 충전 및 로그 생성
   */
  charge(amount: number): User {
    if (amount <= 0) {
      throw new DomainException('충전 금액은 0보다 커야 합니다');
    }

    this.balance += amount;
    this.updatedAt = new Date();

    return this;
  }

  /**
   * 잔액 차감 및 로그 생성
   */
  deduct(amount: number): User {
    if (amount <= 0) {
      throw new DomainException('차감 금액은 0보다 커야 합니다');
    }
    if (this.balance < amount) {
      throw new DomainException('잔액이 부족합니다');
    }
    this.balance -= amount;
    this.updatedAt = new Date();

    return this;
  }
}
