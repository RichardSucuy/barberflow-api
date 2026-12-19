import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service';
import { PrismaService } from '../prisma/prisma.service';

describe('AuthService', () => {
  let service: AuthService;

  const prismaMock = {
    user: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
  };

  const jwtServiceMock = {
    signAsync: jest.fn(),
  };

  const configServiceMock = {
    get: jest.fn((key: string) =>
      key === 'GOOGLE_CLIENT_ID' ? 'test-google-client-id' : undefined,
    ),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: JwtService, useValue: jwtServiceMock },
        { provide: ConfigService, useValue: configServiceMock },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should reject Google token when email_verified is false', async () => {
    jest.spyOn((service as any).googleClient, 'verifyIdToken').mockResolvedValue({
      getPayload: () => ({
        email: 'user@example.com',
        email_verified: false,
        sub: 'google-sub-1',
      }),
    });

    await expect(service.googleAuth({ idToken: 'fake-token' })).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('should throw UnauthorizedException (401) when verifyIdToken rejects (invalid/expired/wrong audience)', async () => {
    jest
      .spyOn((service as any).googleClient, 'verifyIdToken')
      .mockRejectedValue(new Error('Wrong number of segments in token'));

    await expect(service.googleAuth({ idToken: 'invalid-token' })).rejects.toThrow(
      new UnauthorizedException('Token de Google inválido'),
    );
  });
});
