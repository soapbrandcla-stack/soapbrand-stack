'use server';
import { redirect } from 'next/navigation';
import { isDemo } from '@/modules/catalog/source';
import { mailConfigured, sendMail } from '@/modules/mail/send';
import { serviceRpc } from '@/lib/supabase-service';
import { processCustom } from './form';

/*
 * La solicitud entra en el CRM (tablero de Customs, fase «Solicitud») y además
 * se avisa por correo. La base pone el freno (rate_limited) y valida otra vez.
 */
export async function sendCustom(form: FormData): Promise<void> {
  const to = process.env.ORDER_NOTIFY_EMAIL;
  const outcome = await processCustom(form, {
    // Si la base frena el envío, serviceRpc lanza un error con el mensaje «rate_limited».
    save: !isDemo() && process.env.SUPABASE_SERVICE_ROLE_KEY
      ? async (data) => { await serviceRpc('customs_request_submit', { p_data: data }); }
      : null,
    mail: mailConfigured() && to
      ? (m) => sendMail({ ...m, to }, { apiKey: process.env.RESEND_API_KEY!, from: process.env.EMAIL_FROM! })
      : null,
  });
  redirect(outcome === 'enviado' ? '/customs?enviado=1' : `/customs?error=${outcome.slice('error_'.length)}`);
}
