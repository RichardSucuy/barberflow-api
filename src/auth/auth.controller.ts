import { Body, Controller, Post, Get, Req, UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { GoogleAuthDto } from './dto/google-auth.dto';
import {JwtAuthGuard } from './guard/jwt-auth.guard';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}
  
  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Post('google')
  googleAuth(@Body() dto: GoogleAuthDto) {
    return this.authService.googleAuth(dto);
  }

  // Primero, importa el PrismaService si no lo tienes inyectado en el constructor
  // O mejor aún, usa el AuthService para buscarlo.

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@Req() req) {
    // El Guard pone el id del token en req.user.userId o req.user.sub
    const id = req.user.userId || req.user.sub; 
    
    // Llamamos a un nuevo método que crearemos en el AuthService
    return this.authService.validateUserById(id);
  }

}
