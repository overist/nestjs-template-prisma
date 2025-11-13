import {
  Controller,
  Get,
  Patch,
  Param,
  Query,
  Body,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import { ApiTags, ApiResponse, ApiParam } from '@nestjs/swagger';
import { ChargeBalanceRequestDto } from './dto';
import { UserFacade } from './user.facade';
import { UserDomainService } from './user.service';

/**
 * User Controller
 * 사용자 잔액 관리 API
 */
@ApiTags('Users')
@Controller('api/users')
export class UserController {
  constructor(
    private readonly userFacade: UserFacade,
    private readonly userDomain: UserDomainService,
  ) {}

  /**
   * 잔액 조회 (US-004)
   * GET /api/users/:userId/balance
   */
  @Get(':userId/balance')
  @ApiParam({ name: 'userId', description: '사용자 ID' })
  async getBalance(
    @Param('userId', ParseIntPipe) userId: number,
  ): Promise<any> {
    return await this.userDomain.getBalance(userId);
  }

  /**
   * 잔액 충전
   * POST /api/users/:userId/balance/charge
   */
  @Post(':userId/balance/charge')
  async chargeBalance(
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: ChargeBalanceRequestDto,
  ): Promise<any> {
    return await this.userFacade.chargeBalance(userId, dto.amount);
  }

  /**
   * 잔액 차감
   * PATCH /api/users/:userId/balance/deduct
   */
  @Post(':userId/balance/deduct')
  async deductBalance(
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: ChargeBalanceRequestDto,
  ): Promise<any> {
    return await this.userFacade.deductBalance(userId, dto.amount);
  }

  @Post(':userId/balance/event')
  async oneChargeDoubleDeduct(
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: ChargeBalanceRequestDto,
  ): Promise<any> {
    return await this.userFacade.oneChargeDoubleDeduct(userId, dto.amount);
  }
}
