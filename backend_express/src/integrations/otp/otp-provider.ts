export interface OtpSendResult {
  sent: boolean;
  provider: string;
  message: string;
}

export interface OtpProvider {
  sendOtp(mobileE164: string): Promise<OtpSendResult>;
  verifyOtp(mobileE164: string, code: string): Promise<boolean>;
}

/**
 * TR-FR-025: OTP is optional and provider-dependent.
 * When disabled, mobile numbers are explicitly marked `mobile_verified = false`.
 */
export class DisabledOtpProvider implements OtpProvider {
  async sendOtp(): Promise<OtpSendResult> {
    return {
      sent: false,
      provider: 'none',
      message: 'OTP verification is disabled for this release. Mobile number will be labeled unverified.',
    };
  }
  async verifyOtp(): Promise<boolean> {
    return false;
  }
}

export const otpProvider: OtpProvider = new DisabledOtpProvider();
