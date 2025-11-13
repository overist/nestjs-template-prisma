import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import supertest from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

describe('User Transaction E2E Tests', () => {
  let app: INestApplication;
  let prismaService: PrismaService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );

    await app.init();

    prismaService = app.get<PrismaService>(PrismaService);

    // 테스트용 유저 생성
    await prismaService.users.deleteMany();
    await prismaService.users.create({
      data: {
        id: 1,
        balance: 1000,
      },
    });
  });

  afterAll(async () => {
    await prismaService.$disconnect();
    await app.close();
  });

  beforeEach(async () => {
    // 각 테스트마다 잔액 초기화
    await prismaService.users.update({
      where: { id: 1 },
      data: { balance: 1000 },
    });
  });

  describe('트랜잭션 기본 동작 검증 (E2E)', () => {
    it('POST /api/users/:userId/balance/charge - 잔액 충전이 트랜잭션으로 처리되어야 한다', async () => {
      const response = await supertest(app.getHttpServer())
        .post('/api/users/1/balance/charge')
        .send({ amount: 500 })
        .expect(201);

      expect(response.body.balance).toBe(1500);

      // DB 확인
      const user = await prismaService.users.findUnique({ where: { id: 1 } });
      expect(Number(user?.balance)).toBe(1500);
    });

    it('POST /api/users/:userId/balance/deduct - 잔액 차감이 트랜잭션으로 처리되어야 한다', async () => {
      const response = await supertest(app.getHttpServer())
        .post('/api/users/1/balance/deduct')
        .send({ amount: 300 })
        .expect(201);

      expect(response.body.balance).toBe(700);

      const user = await prismaService.users.findUnique({ where: { id: 1 } });
      expect(Number(user?.balance)).toBe(700);
    });
  });

  describe('트랜잭션 롤백 검증 (E2E)', () => {
    it('POST /api/users/:userId/balance/event - 트랜잭션 중 예외 발생 시 전체 롤백되어야 한다', async () => {
      // 초기 잔액: 1000
      // 4000 충전 → 5000
      // 2000 차감 → 3000 (2000 초과로 예외 발생)
      // 예상: 롤백되어 1000 유지

      await supertest(app.getHttpServer())
        .post('/api/users/1/balance/event')
        .send({ amount: 4000 })
        .expect(500); // 내부 서버 오류

      // 롤백 확인
      const user = await prismaService.users.findUnique({ where: { id: 1 } });
      expect(Number(user?.balance)).toBe(1000);
    });

    it('잔액이 부족하면 차감 실패 및 롤백되어야 한다', async () => {
      await supertest(app.getHttpServer())
        .post('/api/users/1/balance/deduct')
        .send({ amount: 5000 })
        .expect(500);

      const user = await prismaService.users.findUnique({ where: { id: 1 } });
      expect(Number(user?.balance)).toBe(1000);
    });
  });

  describe('동시성 제어 검증 (E2E)', () => {
    it('동시에 여러 충전 요청이 들어와도 모두 반영되어야 한다 (FOR UPDATE)', async () => {
      const requests = [
        supertest(app.getHttpServer())
          .post('/api/users/1/balance/charge')
          .send({ amount: 100 }),
        supertest(app.getHttpServer())
          .post('/api/users/1/balance/charge')
          .send({ amount: 200 }),
        supertest(app.getHttpServer())
          .post('/api/users/1/balance/charge')
          .send({ amount: 300 }),
        supertest(app.getHttpServer())
          .post('/api/users/1/balance/charge')
          .send({ amount: 400 }),
        supertest(app.getHttpServer())
          .post('/api/users/1/balance/charge')
          .send({ amount: 500 }),
      ];

      await Promise.all(requests);

      const user = await prismaService.users.findUnique({ where: { id: 1 } });
      // FOR UPDATE로 직렬화되어 Lost Update 방지
      expect(Number(user?.balance)).toBe(2500); // 1000 + (100+200+300+400+500)
    });

    it('동시에 충전과 차감이 발생해도 일관성이 유지되어야 한다', async () => {
      const requests = [
        supertest(app.getHttpServer())
          .post('/api/users/1/balance/charge')
          .send({ amount: 500 }),
        supertest(app.getHttpServer())
          .post('/api/users/1/balance/deduct')
          .send({ amount: 300 }),
      ];

      const results = await Promise.all(requests);

      // 둘 다 성공해야 함
      expect(results[0].status).toBe(201);
      expect(results[1].status).toBe(201);

      const user = await prismaService.users.findUnique({ where: { id: 1 } });
      expect(Number(user?.balance)).toBe(1200); // 1000 + 500 - 300
    });
  });

  describe('복잡한 트랜잭션 시나리오 (E2E)', () => {
    it('충전 후 두배 차감이 단일 트랜잭션으로 처리되어야 한다', async () => {
      const response = await supertest(app.getHttpServer())
        .post('/api/users/1/balance/event')
        .send({ amount: 1000 })
        .expect(201);

      // 1000 충전 → 2000, 2000 차감 → 0
      expect(response.body.balance).toBe(0);

      // DB 확인
      const user = await prismaService.users.findUnique({ where: { id: 1 } });
      expect(Number(user?.balance)).toBe(0);
    });

    it('여러 복잡한 트랜잭션이 동시에 실행되어도 격리되어야 한다', async () => {
      // 사용자 2 추가
      await prismaService.users.create({
        data: {
          id: 2,
          balance: 2000,
        },
      });

      const requests = [
        // User 1: 충전
        supertest(app.getHttpServer())
          .post('/api/users/1/balance/charge')
          .send({ amount: 500 }),
        // User 2: 차감
        supertest(app.getHttpServer())
          .post('/api/users/2/balance/deduct')
          .send({ amount: 500 }),
      ];

      await Promise.all(requests);

      const user1 = await prismaService.users.findUnique({ where: { id: 1 } });
      const user2 = await prismaService.users.findUnique({ where: { id: 2 } });

      expect(Number(user1?.balance)).toBe(1500);
      expect(Number(user2?.balance)).toBe(1500);

      // User 2 정리
      await prismaService.users.delete({ where: { id: 2 } });
    });
  });

  describe('트랜잭션 격리 수준 검증 (E2E)', () => {
    it('FOR UPDATE로 인해 동시 수정이 직렬화되어야 한다', async () => {
      const startTime = Date.now();

      // 동일 사용자에 대한 동시 요청
      const requests = Array(5)
        .fill(null)
        .map(() =>
          supertest(app.getHttpServer())
            .post('/api/users/1/balance/charge')
            .send({ amount: 100 }),
        );

      await Promise.all(requests);

      const endTime = Date.now();
      const duration = endTime - startTime;

      // FOR UPDATE로 인해 직렬화되므로 어느 정도 시간이 걸림
      console.log(`5개 동시 요청 처리 시간: ${duration}ms`);

      const user = await prismaService.users.findUnique({ where: { id: 1 } });
      expect(Number(user?.balance)).toBe(1500); // 1000 + 5*100
    });
  });

  describe('API 유효성 검증 (E2E)', () => {
    it('잘못된 금액으로 충전 시 실패해야 한다', async () => {
      await supertest(app.getHttpServer())
        .post('/api/users/1/balance/charge')
        .send({ amount: -100 })
        .expect(400); // ValidationPipe에서 400 Bad Request 반환

      const user = await prismaService.users.findUnique({ where: { id: 1 } });
      expect(Number(user?.balance)).toBe(1000); // 변경 없음
    });

    it('존재하지 않는 사용자에 대한 요청은 실패해야 한다', async () => {
      await supertest(app.getHttpServer())
        .post('/api/users/999/balance/charge')
        .send({ amount: 100 })
        .expect(500);
    });
  });
});
