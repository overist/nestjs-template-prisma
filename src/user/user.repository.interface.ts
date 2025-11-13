import { User } from './user.entity';

/**
 * User Repository Port
 * 사용자 데이터 접근 계약
 */
export abstract class IUserRepository {
  abstract findById(id: number): Promise<User | null>;
  abstract update(user: User): Promise<User>;
}
