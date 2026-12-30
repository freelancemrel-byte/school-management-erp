import { IsEmail, IsString, MinLength, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class LoginDto {
  @ApiProperty({ example: 'admin@school.local' }) @IsEmail() email!: string;
  @ApiProperty({ example: 'ChangeMe@123' }) @IsString() @MinLength(1) @MaxLength(128) password!: string;
}
export class ChangePasswordDto {
  @ApiProperty() @IsString() currentPassword!: string;
  @ApiProperty() @IsString() @MinLength(8) @MaxLength(128) newPassword!: string;
}
export class RefreshDto {
  @ApiProperty({ required: false }) @IsString() refreshToken?: string;
}
