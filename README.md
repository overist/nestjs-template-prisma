# Prisma + NestJS 트랜잭션 PoC

> AsyncLocalStorage 기반 트랜잭션 전파 및 동시성 제어 검증

## 핵심 기능

- 🔄 **AsyncLocalStorage 기반 트랜잭션 전파** - 파라미터 전달 없이 비동기 컨텍스트로 트랜잭션 클라이언트 자동 전파
- 🎯 **runInTransaction 패턴** - AsyncLocalStorage를 활용한 명시적 트랜잭션 관리
- 🔒 **FOR UPDATE 동시성 제어** - 비관적 잠금으로 Lost Update 방지
- 🌍 **전역 GlobalPrismaModule** - `@Global()` 데코레이터로 싱글톤 보장

---

## 프로젝트 구조

```
src/
├── prisma/
│   ├── prisma.module.ts                  # @Global() 전역 모듈
│   ├── prisma.service.ts                 # AsyncLocalStorage 트랜잭션 관리
│   └── prisma-transaction.types.ts       # 트랜잭션 옵션 타입 정의
├── user/
│   ├── user.controller.ts                # REST API
│   ├── user.facade.ts                    # 트랜잭션 조율 (runInTransaction 사용)
│   ├── user.service.ts                   # 도메인 로직
│   ├── user.repository.ts                # FOR UPDATE 구현
│   ├── user.repository.interface.ts      # 레포지토리 인터페이스
│   ├── user.entity.ts                    # 도메인 엔티티
│   ├── exception.ts                      # 도메인 예외
│   └── dto/                              # DTO 정의
└── app.module.ts
```

---

## 핵심 구현

### 1. 전역 GlobalPrismaModule (싱글톤 보장)

```typescript
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class GlobalPrismaModule {}
```

**참고**: AsyncLocalStorage 컨텍스트는 AsyncLocalStorage 인스턴스에 바인딩됩니다. 트랜잭션 전파를 앱 전역에서 기대하려면 동일한 AsyncLocalStorage 인스턴스를 사용해야 합니다. 일반적인 보장 방법:

- PrismaService를 전역 싱글톤으로 등록(현재 구현) — 가장 단순한 방법
- AsyncLocalStorage를 별도 싱글톤(예: TransactionContextService)으로 분리해 PrismaService와 데코레이터가 해당 인스턴스를 주입받아 사용 — 더 명시적이고 테스트하기 쉬움

즉, "PrismaService가 반드시 전역 싱글톤이어야 한다"는 절대 명제는 아니지만, 컨텍스트 전파를 보장하려면 앱에서 AsyncLocalStorage 인스턴스가 일관되게 사용되도록 구성해야 합니다.

### 2. AsyncLocalStorage 기반 트랜잭션 전파

```typescript
export class PrismaService extends PrismaClient {
  private readonly txStorage =
    new AsyncLocalStorage<Prisma.TransactionClient>();

  async runInTransaction<T>(
    handler: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: TransactionOptions,
  ): Promise<T> {
    return this.$transaction(
      async (tx) => this.txStorage.run(tx, () => handler(tx)),
      options,
    );
  }

  getClient(): Prisma.TransactionClient | PrismaClient {
    return this.txStorage.getStore() ?? this; // 트랜잭션 or 기본 클라이언트
  }

  getTransactionClient(): Prisma.TransactionClient | null {
    return this.txStorage.getStore() ?? null;
  }
}
```

**작동 원리**: 트랜잭션 시작 → AsyncLocalStorage 저장 → 비동기 체인 전체에서 공유 → 예외 시 자동 롤백

### 3. runInTransaction 패턴

실제 사용 예시 (`user.facade.ts`):

```typescript
@Injectable()
export class UserFacade {
  constructor(
    private readonly prisma: PrismaService,
    private readonly userRepository: IUserRepository,
    private readonly userService: UserDomainService,
  ) {}

  async chargeBalance(userId: number, amount: number): Promise<User> {
    return this.prisma.runInTransaction(async () => {
      const user = await this.userService.findOneOrFail(userId);
      const chargedUser = await this.userService.chargeBalance(user.id, amount);
      return chargedUser;
    });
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
}
```

**특징:**

- `runInTransaction` 내부의 모든 DB 작업이 단일 트랜잭션으로 실행됨
- 하위 서비스/레포지토리는 `getClient()` 또는 `getTransactionClient()`로 트랜잭션 클라이언트 자동 획득
- 옵션: `timeout`, `isolationLevel`, `maxWait` 지원

```typescript
// 격리 수준 지정 예시
await this.prisma.runInTransaction(
  async () => {
    /* ... */
  },
  { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
);
```

### 4. FOR UPDATE 동시성 제어

실제 구현 (`user.repository.ts`):

```typescript
@Injectable()
export class UserRepository implements IUserRepository {
  constructor(private readonly prisma: PrismaService) {}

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
}
```

**작동 원리:**

- `getTransactionClient()`로 트랜잭션 컨텍스트 확인
- 트랜잭션 안에서는 `FOR UPDATE`로 행 잠금 → Lost Update 방지
- 트랜잭션 밖에서는 일반 조회

---

## 빠른 시작

```bash
pnpm install
pnpm prisma:pull          # DB → Prisma 스키마 동기화
pnpm prisma:generate      # 타입 생성
pnpm start:dev            # 개발 서버
pnpm test:e2e             # E2E 테스트
```

---

## 사용 패턴

### ✅ 권장

```typescript
// 1. runInTransaction으로 트랜잭션 경계 설정
async chargeBalance(userId: number, amount: number): Promise<User> {
  return this.prisma.runInTransaction(async () => {
    const user = await this.userService.findOneOrFail(userId);
    const chargedUser = await this.userService.chargeBalance(user.id, amount);
    return chargedUser;
  });
}

// 2. 복잡한 플로우 (여러 작업 조합)
async oneChargeDoubleDeduct(userId: number, amount: number): Promise<User> {
  return this.prisma.runInTransaction(async () => {
    const user = await this.userService.findOneOrFail(userId);
    await this.userService.chargeBalance(user.id, amount);
    await this.userService.deductBalance(user.id, amount * 2);
    return user;
  });
}

// 3. 에러 처리 (반드시 rethrow)
async safeOperation(userId: number): Promise<User> {
  return this.prisma.runInTransaction(async () => {
    try {
      const user = await this.userService.findOneOrFail(userId);
      // 작업 수행
      return user;
    } catch (err) {
      this.logger.error(err);
      throw err; // 롤백 위해 필수
    }
  });
}

// 4. 격리 수준 지정
async criticalOperation(): Promise<void> {
  return this.prisma.runInTransaction(
    async () => {
      // 중요한 작업
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );
}
```

### ❌ 안티패턴

```typescript
// 1. 트랜잭션 내 외부 사이드이펙트
async bad() {
  return this.prisma.runInTransaction(async () => {
    await this.userRepository.update(...);
    await this.emailService.send(...); // ❌ 롤백되어도 메일 발송됨
  });
}

// 2. 에러 swallow
async bad2() {
  return this.prisma.runInTransaction(async () => {
    try {
      await this.userService.doWork();
    } catch (err) {
      console.log(err);
      return; // ❌ 롤백 안 됨
    }
  });
}

// 3. 트랜잭션 없이 FOR UPDATE 의존
async bad3() {
  // ❌ 트랜잭션 컨텍스트 없이 호출하면 FOR UPDATE가 적용되지 않음
  const user = await this.userRepository.findById(userId);
  await this.userRepository.update(user);
}
```

---

## 주의사항

### 트랜잭션 롤백 조건

✅ **자동 롤백**: 예외 발생, 쿼리 실패, 타임아웃  
❌ **롤백 안 됨**: 예외 swallow, 외부 사이드이펙트(파일/API/메일)

### 타임아웃

```typescript
// 디버깅 시 타임아웃 연장
await this.prisma.runInTransaction(
  async () => {
    // 복잡한 작업
  },
  { timeout: 60000 }, // 60초
);
```

### AsyncLocalStorage 안전성

- AsyncLocalStorage 컨텍스트는 인스턴스 단위로 유지됩니다. 트랜잭션 전파를 기대하려면 동일한 AsyncLocalStorage 인스턴스를 사용하는 것이 필요합니다. 이를 보장하는 방법으로는 PrismaService를 전역 싱글톤으로 등록하거나, AsyncLocalStorage를 별도 싱글톤 서비스로 추출해 주입하는 방식이 있습니다.
- 일반적으로 Node의 내장 비동기 API(프로미스, 타이머 등)는 async_hooks를 통해 컨텍스트를 전파합니다. 다만 워커/프로세스 경계, 일부 네이티브 애드온, 또는 외부 라이브러리의 비표준 비동기 경계에서는 전파가 깨질 수 있습니다. 중요한 경로(예: 타이머, 외부 라이브러리 호출 등)는 직접 테스트해 확인하세요.

---

## 참고

- [Prisma Transactions](https://www.prisma.io/docs/concepts/components/prisma-client/transactions)
- [AsyncLocalStorage](https://nodejs.org/api/async_context.html#class-asynclocalstorage)
