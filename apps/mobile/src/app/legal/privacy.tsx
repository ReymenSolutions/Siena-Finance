import { LegalDocument } from '../../features/legal';

/** Aviso / política de privacidad de Siena. */
export default function Privacy() {
  return (
    <LegalDocument
      title="Política de privacidad"
      intro="Tu información financiera es sensible. Aquí explicamos qué datos usa Siena, para qué, dónde se guardan, con quién se comparten y qué puedes hacer con ellos."
      sections={[
        {
          title: 'Responsable',
          paragraphs: [
            'El responsable de tus datos es quien administra el servidor de Siena en el que tienes tu cuenta. Para ejercer tus derechos o hacer preguntas, contacta al desarrollador desde «Connect with the Dev» (Instagram @reynol_1).',
          ],
        },
        {
          title: 'Qué datos usamos',
          paragraphs: [
            'Cuenta: nombre, correo, contraseña (guardada solo como hash, nunca en texto), llaves de acceso y, si la activas, tu verificación en dos pasos.',
            'Finanzas que tú registras: cuentas, saldos, movimientos, categorías, presupuestos, deudas, metas, inversiones, notas y etiquetas.',
            'Compras de Apple Pay (si conectas Atajos): monto, comercio, nombre de la tarjeta en Wallet y hora; la ubicación solo si activas esa opción. Siena nunca recibe el número de tu tarjeta, CVV, fecha de vencimiento ni credenciales del banco.',
            'Seguridad: dispositivos y sesiones, fecha de último uso, dirección IP y eventos como inicios de sesión, para protegerte y avisarte de accesos nuevos.',
          ],
        },
        {
          title: 'Para qué los usamos',
          paragraphs: [
            'Solo para darte el servicio: guardar y sincronizar tus registros entre tus dispositivos, hacer los cálculos que ves, enviarte avisos (presupuestos, pagos, compras detectadas, seguridad) y proteger tu cuenta.',
            'No vendemos tus datos, no mostramos publicidad y no los usamos para perfiles comerciales.',
          ],
        },
        {
          title: 'Dónde se guardan',
          paragraphs: [
            'En el servidor de Siena, separados por usuario y cifrados en disco con la clave del servidor, y en tus dispositivos. Cada persona solo ve sus propios datos; el administrador puede aprobar o quitar cuentas pero la app no le muestra tus finanzas. Quien administra el servidor tiene su clave de cifrado.',
            'En computadoras compartidas, cada cuenta guarda sus datos por separado en el navegador. Cierra sesión al terminar.',
          ],
        },
        {
          title: 'Con quién se comparten',
          paragraphs: [
            'Solo con estos servicios, y solo lo necesario para cada función:',
            '• Anthropic (Claude), cuando usas funciones de IA como «Pregúntale a Siena», registro por frase o escanear recibos: el texto o la imagen que envías y el contexto necesario para responder.',
            '• Proveedores de precios y tipos de cambio (Finnhub, Yahoo Finance, Stooq, Frankfurter): solo los símbolos de las acciones o las monedas; nunca tus cantidades ni tu identidad.',
            '• Verificación de contraseñas filtradas (Have I Been Pwned): solo los primeros 5 caracteres de un hash de la contraseña, nunca la contraseña.',
            '• El servicio de correo del servidor, si está configurado, para invitaciones y recuperación de contraseña.',
            '• Mercado Pago, si pagas Siena+ con él: procesa el pago en su propia página. Siena no ve los datos de tu tarjeta ni de tu cuenta; solo recibe de Mercado Pago el número del pago, su estado y el monto, para activar tu Siena+.',
            '• Stripe, si te suscribes a Siena+: procesa el pago con tarjeta en su propia página. Siena nunca ve el número de tu tarjeta; solo guarda tu identificador de cliente en Stripe y las fechas de tu suscripción.',
            'También podríamos entregar datos si una autoridad competente lo exige conforme a la ley.',
          ],
        },
        {
          title: 'Cuánto tiempo',
          paragraphs: [
            'Mientras tengas tu cuenta. Las sesiones inactivas vencen solas y los eventos de seguridad antiguos se depuran. Si borras tus datos (Borrar mis datos → También el servidor) o tu cuenta, se eliminan del servidor. El registro de auditoría, que no contiene datos financieros, se conserva hasta un año; las copias de seguridad del servidor se sobrescriben con el tiempo.',
          ],
        },
        {
          title: 'Tus derechos',
          paragraphs: [
            'Puedes acceder a tus datos, corregirlos, cancelarlos u oponerte a su uso (derechos ARCO), así como exportarlos: desde la app (Exportar CSV y PDF, Copia de seguridad, Borrar mis datos) o pidiéndolo al contacto de arriba.',
          ],
        },
        {
          title: 'Seguridad',
          paragraphs: [
            'Usamos HTTPS, contraseñas con hash, cookies seguras, límites de intentos, cifrado en disco y alertas de nuevos accesos. Ningún sistema es infalible: usa una contraseña única y activa la llave de acceso o la verificación en dos pasos.',
          ],
        },
        {
          title: 'Menores de edad',
          paragraphs: ['Siena está pensada para personas mayores de 18 años.'],
        },
        {
          title: 'Cambios',
          paragraphs: ['Si esta política cambia, verás la nueva fecha de actualización en esta pantalla.'],
        },
      ]}
    />
  );
}
