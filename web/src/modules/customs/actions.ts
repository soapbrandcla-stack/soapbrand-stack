'use server';
import { redirect } from 'next/navigation';
import { isDemo } from '@/modules/catalog/source';
import { mailConfigured, sendMail } from '@/modules/mail/send';
import { serviceRpc } from '@/lib/supabase-service';
import { customMail, readCustom, validateCustom } from './form';

/*
 * La solicitud entra en el CRM (tablero de Customs, fase «Solicitud») y además
 * se avisa por correo. Basta con que una de las dos cosas funcione.
 */
export async function sendCustom(form: FormData): Promise<void> {
  if (String(form.get('web') ?? '') !== '') redirect('/customs?enviado=1'); // trampa para bots
  const r = validateCustom(readCustom(form));
  if (!r.ok) redirect(`/customs?error=${r.error}`);

  let saved = false;
  if (!isDemo() && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      await serviceRpc('customs_request_submit', { p_data: r.data });
      saved = true;
    } catch (e) {
      console.error('customs: no se pudo guardar en el CRM', e);
    }
  }

  let mailed = false;
  const to = process.env.ORDER_NOTIFY_EMAIL;
  if (mailConfigured() && to) {
    try {
      await sendMail({ ...customMail(r.data), to }, {
        apiKey: process.env.RESEND_API_KEY!,
        from: process.env.EMAIL_FROM!,
      });
      mailed = true;
    } catch (e) {
      console.error('customs: no se pudo enviar', e);
    }
  }

  if (!saved && !mailed) redirect('/customs?error=correo');
  redirect('/customs?enviado=1');
}
