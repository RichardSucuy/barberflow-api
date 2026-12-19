import { Injectable, ConflictException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { GoogleAuthDto } from './dto/google-auth.dto';
import { hashPassword } from './utils/password.util';
import { comparePassword } from './utils/compare-password.util';
import { PrismaService } from '../prisma/prisma.service';
import { AuthProvider } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';
import { OAuth2Client, TokenPayload } from 'google-auth-library';

@Injectable()
export class AuthService {

  private googleClient: OAuth2Client;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,

  ) {
    this.googleClient = new OAuth2Client(
      config.get('GOOGLE_CLIENT_ID'),
    );
  }

  async register(dto: RegisterDto) {
    const existingUser = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (existingUser) {
      throw new ConflictException('El email ya está registrado');
    }

    const passwordHash = await hashPassword(dto.password);

    const user = await this.prisma.user.create({
      data: {
        name: dto.name,
        email: dto.email,
        passwordHash,
        authProvider: AuthProvider.LOCAL,
      },
    });

    return {
      id: user.id,
      email: user.email,
      name: user.name,
    };
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (!user || !user.passwordHash) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    const passwordValid = await comparePassword(dto.password, user.passwordHash);
    if (!passwordValid) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    const payload = {
      sub: user.id,
      email: user.email,
      name: user.name, // 👈 Paso 1: Agregamos el nombre al token
    };

    const accessToken = await this.jwtService.signAsync(payload);
    // 👈 Paso 2: Devolvemos el objeto user completo al frontend
    return { 
      accessToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name
      }
    };

  }
  

  async googleAuth(dto: GoogleAuthDto) {
    let payload: TokenPayload | undefined;
    try {
      const ticket = await this.googleClient.verifyIdToken({
        idToken: dto.idToken,
        audience: this.config.get('GOOGLE_CLIENT_ID'),
      });
      payload = ticket.getPayload();
    } catch {
      throw new UnauthorizedException('Token de Google inválido');
    }

    if (!payload || !payload.email || payload.email_verified !== true) {
      throw new UnauthorizedException('Token de Google inválido o correo no verificado');
    }

    let user = await this.prisma.user.findUnique({
      where: { email: payload.email },
    });

    if (!user) {
      user = await this.prisma.user.create({
        data: {
          email: payload.email,
          name: payload.name || payload.email,
          authProvider: AuthProvider.GOOGLE,
          providerId: payload.sub,
        },
      });
    } else if (!user.providerId && payload.sub) {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: { providerId: payload.sub },
      });
    }

    const jwtPayload = {
      sub: user.id,
      email: user.email,
      name: user.name,
    };
    const accessToken = await this.jwtService.signAsync(jwtPayload);
    return { accessToken, user: { id: user.id, email: user.email, name: user.name } };
  }


  async validateUserById(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true, // 👈 Ahora sí estamos trayendo el nombre de la DB
      },
    });
    
    if (!user) throw new UnauthorizedException();
    
    // Mapeamos para que el frontend reciba userId en lugar de id si es necesario
    return {
      userId: user.id,
      email: user.email,
      name: user.name,
    };
  }
}
