'use server';
import { redirect } from 'next/navigation';
import { mailConfigured, sendMail } from '@/modules/mail/send';
import { customMail, readCustom, validateCustom } from './form';

export async function sendCustom(form: FormData): Promise<void> {
  if (String(form.get('web') ?? '') !== '') redirect('/customs?enviado=1'); // trampa para bots
  const r = validateCustom(readCustom(form));
  if (!r.ok) redirect(`/customs?error=${r.error}`);
  const to = process.env.ORDER_NOTIFY_EMAIL;
  if (!mailConfigured() || !to) redirect('/customs?error=correo');
  try {
    await sendMail({ ...customMail(r.data), to }, {
      apiKey: process.env.RESEND_API_KEY!,
      from: process.env.EMAIL_FROM!,
    });
  } catch (e) {
    console.error('customs: no se pudo enviar', e);
    redirect('/customs?error=correo');
  }
  redirect('/customs?enviado=1');
}
