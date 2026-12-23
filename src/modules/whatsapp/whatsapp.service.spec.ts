import { BadRequestException, HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { Test, TestingModule } from '@nestjs/testing';
import { WhatsappService } from './whatsapp.service';
import { PrismaService } from '../../config/prisma.service';
import { Aes256GcmService } from '../../common/encryption/aes-256-gcm.service';
import { MetaAuthService } from '../meta-auth/meta-auth.service';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const accountFixture = {
  id: 'account-1',
  userId: 'user-1',
  wabaId: 'waba-1',
  phoneNumberId: 'phone-1',
  userAccessToken: 'ciphertext',
  tokenIv: 'iv',
  tokenAuthTag: 'auth-tag',
  status: 'CONNECTED',
};

describe('WhatsappService.registerPhoneNumber', () => {
  let service: WhatsappService;
  let prisma: {
    whatsappAccount: {
      findFirst: jest.Mock<() => Promise<unknown>>;
      update: jest.Mock<() => Promise<unknown>>;
    };
  };
  let httpPost: jest.Mock<() => unknown>;
  let decrypt: jest.Mock<() => string>;

  beforeEach(async () => {
    prisma = {
      whatsappAccount: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
    };
    httpPost = jest.fn();
    decrypt = jest.fn<() => string>().mockReturnValue('plain-token');

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WhatsappService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) =>
              key === 'encryption.key' ? 'test-key' : 'v21.0',
            ),
          },
        },
        { provide: HttpService, useValue: { post: httpPost } },
        { provide: PrismaService, useValue: prisma },
        { provide: Aes256GcmService, useValue: { decrypt } },
        {
          provide: MetaAuthService,
          useValue: { subscribeAppToWaba: jest.fn<() => Promise<void>>().mockResolvedValue(undefined) },
        },
      ],
    }).compile();

    service = module.get<WhatsappService>(WhatsappService);
  });

  it('registra o número na Meta e marca status REGISTERED', async () => {
    prisma.whatsappAccount.findFirst.mockResolvedValue(accountFixture);
    httpPost.mockReturnValue({
      toPromise: jest
        .fn<() => Promise<unknown>>()
        .mockResolvedValue({ data: { success: true } }),
    });
    prisma.whatsappAccount.update.mockResolvedValue({});

    const result = await service.registerPhoneNumber(
      'user-1',
      'waba-1',
      '123456',
    );

    expect(prisma.whatsappAccount.findFirst).toHaveBeenCalledWith({
      where: { userId: 'user-1', wabaId: 'waba-1' },
    });
    expect(decrypt).toHaveBeenCalledWith(
      'ciphertext',
      'test-key',
      'iv',
      'auth-tag',
    );
    expect(httpPost).toHaveBeenCalledWith(
      'https://graph.facebook.com/v21.0/phone-1/register',
      { messaging_product: 'whatsapp', pin: '123456' },
      {
        headers: {
          Authorization: 'Bearer plain-token',
          'Content-Type': 'application/json',
        },
      },
    );
    expect(prisma.whatsappAccount.update).toHaveBeenCalledWith({
      where: { id: 'account-1' },
      data: { status: 'REGISTERED' },
    });
    expect(result).toEqual({ success: true, data: { success: true } });
  });

  it('falha sem chamar a Meta quando phoneNumberId não existe', async () => {
    prisma.whatsappAccount.findFirst.mockResolvedValue({
      ...accountFixture,
      phoneNumberId: null,
    });

    await expect(
      service.registerPhoneNumber('user-1', 'waba-1', '123456'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(httpPost).not.toHaveBeenCalled();
    expect(prisma.whatsappAccount.update).not.toHaveBeenCalled();
  });

  it('falha sem chamar a Meta quando o token não está salvo', async () => {
    prisma.whatsappAccount.findFirst.mockResolvedValue({
      ...accountFixture,
      tokenAuthTag: null,
    });

    await expect(
      service.registerPhoneNumber('user-1', 'waba-1', '123456'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(httpPost).not.toHaveBeenCalled();
    expect(prisma.whatsappAccount.update).not.toHaveBeenCalled();
  });

  it('repassa o erro da Meta sem marcar REGISTERED', async () => {
    prisma.whatsappAccount.findFirst.mockResolvedValue(accountFixture);
    httpPost.mockReturnValue({
      toPromise: jest.fn<() => Promise<unknown>>().mockRejectedValue({
        response: {
          status: 400,
          data: { error: { message: '(#133010) Account not registered' } },
        },
      }),
    });

    const error = await service
      .registerPhoneNumber('user-1', 'waba-1', '000000')
      .catch((err) => err);

    expect(error).toBeInstanceOf(HttpException);
    expect(error.message).toBe('(#133010) Account not registered');
    expect(prisma.whatsappAccount.update).not.toHaveBeenCalled();
  });
});
