export type DiaryFeedbackLanguage = 'en' | 'ru';

export type AdminDiaryFeedbackPreview =
    | {
          status: 'ready';
          recipient: string;
          language: DiaryFeedbackLanguage;
          subject: string;
          htmlBody: string;
          textBody: string;
          confirmationToken: string;
      }
    | { status: 'template_unavailable'; language: DiaryFeedbackLanguage }
    | { status: 'recipient_unavailable' | 'queued' };
