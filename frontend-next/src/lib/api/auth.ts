import { apiFetch, buildQueryString } from './client';
import type {
  AdminLoginRequest,
  AuthMeResponse,
  AuthUserDto,
  CaptchaConfigResponse,
  ChangePasswordRequest,
  ForgotPasswordRequest,
  LoginRequest,
  RegisterRequest,
  ResetPasswordRequest
} from '@/types/api';

export const authApi = {
  getCaptchaConfig() {
    return apiFetch<CaptchaConfigResponse>('/auth/captcha-config', { cache: 'no-store' });
  },

  getMe() {
    return apiFetch<AuthMeResponse>('/auth/me', { cache: 'no-store' });
  },

  registerClient(body: RegisterRequest) {
    return apiFetch<{
      message: string;
      user: AuthUserDto;
      emailSent: boolean;
      emailSimulated: boolean;
      emailMode: string;
      emailError: string | null;
    }>('/auth/register', {
      method: 'POST',
      body
    });
  },

  loginClient(body: LoginRequest) {
    return apiFetch<{ message: string; user: AuthUserDto }>('/auth/login', {
      method: 'POST',
      body
    });
  },

  resendVerification() {
    return apiFetch<{
      message: string;
      alreadyVerified?: boolean;
      emailSent: boolean;
      emailSimulated?: boolean;
      emailMode?: string;
      emailError?: string | null;
    }>('/auth/resend-verification', {
      method: 'POST',
      body: {}
    });
  },

  getGoogleOAuthUrl(returnOrigin?: string) {
    const base = (process.env.NEXT_PUBLIC_API_BASE_URL || '/api').replace(/\/$/, '');
    return `${base}/auth/google${buildQueryString({ returnOrigin })}`;
  },

  adminLogin(body: AdminLoginRequest) {
    return apiFetch<{ message: string; user: AuthUserDto }>('/auth/admin/login', {
      method: 'POST',
      body
    });
  },

  forgotAdminPassword(body: ForgotPasswordRequest) {
    return apiFetch<{ message: string }>('/auth/admin/forgot-password', {
      method: 'POST',
      body
    });
  },

  resetAdminPassword(body: ResetPasswordRequest) {
    return apiFetch<{ message: string; sessionRevoked: boolean }>('/auth/admin/reset-password', {
      method: 'POST',
      body
    });
  },

  changePassword(body: ChangePasswordRequest) {
    return apiFetch<{ message: string; sessionRevoked: boolean }>('/auth/change-password', {
      method: 'POST',
      body
    });
  },

  logout() {
    return apiFetch<{ message: string }>('/auth/logout', {
      method: 'POST',
      body: {}
    });
  }
};
