import { LegalDocument } from '../../features/legal';

/** Términos de servicio de Siena. */
export default function Terms() {
  return (
    <LegalDocument
      title="Términos de servicio"
      intro="Estos términos regulan el uso de Siena, una app para organizar tus finanzas personales. Al crear una cuenta o usar Siena aceptas estos términos. Si no estás de acuerdo, no la uses."
      sections={[
        {
          title: 'Qué es Siena',
          paragraphs: [
            'Siena te ayuda a registrar cuentas, gastos, ingresos, presupuestos, deudas, metas e inversiones, y a ver cálculos como tu Balance disponible, Seguro para gastar o el rendimiento estimado de una cuenta.',
            'Siena no es un banco, casa de bolsa ni asesor financiero. No mueve dinero, no se conecta a tus cuentas bancarias y no ejecuta operaciones: todo lo que ves son registros que tú (o los atajos que configuras) capturan.',
          ],
        },
        {
          title: 'Acceso y cuentas',
          paragraphs: [
            'El acceso es por invitación o por solicitud aprobada por el administrador del servidor. Tu cuenta es personal: no compartas tu contraseña. Eres responsable de lo que se haga con tu sesión.',
            'Protege tu cuenta con una contraseña única y, si puedes, con llave de acceso (Face ID o huella) o verificación en dos pasos. Si crees que alguien entró a tu cuenta, cierra las sesiones en Configuración → Sesiones activas y cambia tu contraseña.',
            'El administrador puede suspender o eliminar cuentas que se usen de forma abusiva o que pongan en riesgo el servicio o a otros usuarios.',
          ],
        },
        {
          title: 'No es asesoría financiera',
          paragraphs: [
            'Los cálculos (saldos, proyecciones, rendimientos, intereses, precios de acciones, tipos de cambio y respuestas de «Pregúntale a Siena») son estimaciones informativas basadas en tus registros y en datos de terceros que pueden tener retrasos o errores.',
            'Antes de tomar decisiones importantes, verifica con tu banco, tu institución o un profesional. Siena no garantiza ganancias ni resultados.',
          ],
        },
        {
          title: 'Tus datos y tu responsabilidad',
          paragraphs: [
            'Los datos que registras son tuyos. Tú decides qué capturas y eres responsable de que sea correcto. Puedes exportarlos (CSV, PDF o copia de seguridad) y borrarlos cuando quieras.',
            'Cómo tratamos tus datos está en la Política de privacidad, que forma parte de estos términos.',
          ],
        },
        {
          title: 'Integraciones',
          paragraphs: [
            'Si conectas Atajos de iOS / Apple Pay, tu iPhone envía a Siena el monto, el comercio y el nombre de la tarjeta de cada compra. El token de Atajos es secreto: si lo compartes, otra persona podría registrar compras en tu cuenta. Puedes regenerarlo o desconectarlo en cualquier momento.',
            'Apple, tu banco y los proveedores de precios y tipos de cambio son servicios de terceros con sus propias condiciones; Siena no controla su disponibilidad ni su exactitud.',
          ],
        },
        {
          title: 'Siena+ y pagos',
          paragraphs: [
            'Lo básico de Siena es gratis. Siena+ es opcional: se paga con tarjeta, cada mes o cada año, en pesos mexicanos, y el pago lo procesa Stripe en su propia página. Siena no ve ni guarda los datos de tu tarjeta.',
            'La suscripción se renueva sola hasta que la canceles. Puedes cancelarla, cambiar tu tarjeta y ver tus facturas cuando quieras en Siena+ → Administrar suscripción. Al cancelar conservas Siena+ hasta el final del periodo que ya pagaste.',
            'También puedes pagar un periodo con Mercado Pago (tarjeta, OXXO, transferencia o saldo): un solo pago por un mes o un año, que no se renueva solo y se suma al tiempo de Siena+ que ya tengas. Mercado Pago tiene sus propios términos.',
            'También hay un pago único: un año, o «de por vida» cuando está disponible. «De por vida» significa mientras Siena exista como servicio; si algún día se cierra, se avisará con anticipación para que exportes tu información.',
            'Si el precio cambia, el cambio no afecta el periodo que ya pagaste. Si tienes un problema con un cobro, escribe al contacto del final para revisarlo.',
          ],
        },
        {
          title: 'Uso permitido',

          paragraphs: [
            'No uses Siena para actividades ilegales, para intentar acceder a cuentas o datos de otras personas, para saturar o atacar el servidor, ni para hacer ingeniería inversa de sus medidas de seguridad.',
          ],
        },
        {
          title: 'Disponibilidad y cambios',
          paragraphs: [
            'Siena se ofrece «tal cual», sin garantía de disponibilidad continua. Puede haber interrupciones por mantenimiento, fallas o causas externas. Haz copias de seguridad de lo que te importe.',
            'Siena puede cambiar, agregar o retirar funciones. Si estos términos cambian de forma importante, lo verás en la app con una nueva fecha de actualización.',
          ],
        },
        {
          title: 'Limitación de responsabilidad',
          paragraphs: [
            'En la medida que permita la ley, Siena y su desarrollador no son responsables por pérdidas derivadas de decisiones tomadas con base en la app, de errores en datos de terceros, de registros incorrectos o de accesos causados por no proteger tus credenciales.',
          ],
        },
        {
          title: 'Terminar',
          paragraphs: [
            'Puedes dejar de usar Siena cuando quieras y borrar tus datos desde Configuración. El administrador puede cerrar el servicio avisando con anticipación razonable para que exportes tu información.',
          ],
        },
        {
          title: 'Ley aplicable y contacto',
          paragraphs: [
            'Estos términos se rigen por las leyes de los Estados Unidos Mexicanos. Para dudas o aclaraciones, escribe al desarrollador desde «Connect with the Dev» en la pestaña Más (Instagram @reynol_1).',
          ],
        },
      ]}
    />
  );
}
