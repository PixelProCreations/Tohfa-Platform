/**
 * The signed-in admin's own account, wired as the Super Admin mobile api/profile.ts wires it.
 * Paths and permission codes: see the header of settings.logic.ts. Every route acts on the caller
 * from the access token; none takes a user id, so none is sent. None moves money, so none carries
 * an Idempotency-Key. Auth headers and problem+json -> error come from auth.interceptor.
 */
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  AdminNotificationCategory,
  AdminNotificationPreferencesDto,
  ChangePasswordBody,
  CurrentUserDto,
  HelpResponseDto,
  Locale,
  MySessionDto,
  UpdateMeBody,
} from './settings.logic';

@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly http = inject(HttpClient);

  me(): Observable<CurrentUserDto> {
    return this.http.get<CurrentUserDto>('/v1/auth/me');
  }

  /** BR-33 / BR-82: the body is rebuilt from an allow-list so mobile/email can never be sent. */
  updateMe(body: UpdateMeBody): Observable<CurrentUserDto> {
    return this.http.patch<CurrentUserDto>('/v1/auth/me', { fullName: body.fullName, preferredLocale: body.preferredLocale });
  }

  sessions(): Observable<MySessionDto[]> {
    return this.http.get<MySessionDto[]>('/v1/auth/me/sessions');
  }

  /** 204; the server then revokes EVERY session of the account, this one included. */
  changePassword(body: ChangePasswordBody): Observable<void> {
    return this.http.post<void>('/v1/auth/me/change-password', { currentPassword: body.currentPassword, newPassword: body.newPassword });
  }

  /** Revokes the current session's refresh token (204). */
  logout(): Observable<void> {
    return this.http.post<void>('/v1/auth/logout', {});
  }

  notificationPreferences(): Observable<AdminNotificationPreferencesDto> {
    return this.http.get<AdminNotificationPreferencesDto>('/v1/notification-preferences/admin');
  }

  updateNotificationPreference(category: AdminNotificationCategory, enabled: boolean): Observable<{ category: AdminNotificationCategory; enabled: boolean }> {
    return this.http.patch<{ category: AdminNotificationCategory; enabled: boolean }>(
      `/v1/notification-preferences/admin/${encodeURIComponent(category)}`,
      { enabled },
    );
  }

  /** Published help in `locale` (mobile sends no category: the chips filter on the client). */
  help(locale: Locale): Observable<HelpResponseDto> {
    return this.http.get<HelpResponseDto>('/v1/admin/help', { params: new HttpParams().set('locale', locale) });
  }
}
