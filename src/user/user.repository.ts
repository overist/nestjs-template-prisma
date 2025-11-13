import { Injectable } from '@nestjs/common';
import { User } from './user.entity';
import { IUserRepository } from './user.repository.interface';
import { Prisma } from '@prisma/client';
import { DomainException } from './exception';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class UserRepository implements IUserRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 트랜잭션 컨텍스트가 있다면 해당 클라이언트를, 없다면 기본 클라이언트를 돌려준다.
   */
  private get prismaClient(): Prisma.TransactionClient | PrismaService {
    return this.prisma.getClient();
  }

  async findById(id: number): Promise<User | null> {
    const tx = this.prisma.getTransactionClient();

    // 트랜잭션 컨텍스트가 있으면 FOR UPDATE 사용
    if (tx) {
      const recordList: User[] =
        await tx.$queryRaw`SELECT * FROM users WHERE id = ${id} FOR UPDATE`;
      const record = recordList.length > 0 ? recordList[0] : null;
      return record ? this.mapToDomain(record) : null;
    }

    // 트랜잭션 컨텍스트가 없으면 일반 조회
    const record = await this.prismaClient.users.findUnique({ where: { id } });
    return record ? this.mapToDomain(record) : null;
  }
  async update(user: User): Promise<User> {
    const updated = await this.prismaClient.users.update({
      where: { id: user.id },
      data: {
        balance: user.balance,
        updated_at: user.updatedAt,
      },
    });
    return this.mapToDomain(updated);
  }

  /**
   * Helper 도메인 맵퍼
   */
  private mapToDomain(record: any): User {
    const maybeDecimal = record.balance as { toNumber?: () => number };
    const balance =
      typeof maybeDecimal?.toNumber === 'function'
        ? maybeDecimal.toNumber()
        : Number(record.balance);
    return new User(record.id, balance, record.created_at, record.updated_at);
  }
}
