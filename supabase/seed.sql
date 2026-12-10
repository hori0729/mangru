-- Mensajes de sistema. Remitentes inventados: ninguna marca real.
-- patron = nombre del tipo de estafa (lo que muestra el detector).

-- Ronda 1 · ¿Estafa o real?
insert into public.mensajes (texto, remitente, es_estafa, origen, ronda, canal, patron) values
('AUTOPISTA CENTRAL-SUR: Registra una infracción por pase diario impago. Evite la multa de 1,5 UTM pagando hoy en: pase-diario-cl.info/pagar', 'AutoviaPass', true, 'sistema', 1, 'sms', 'Falsa multa de autopista'),
('Hola mamá, se me cayó el celu al agua y este es mi número nuevo. Guárdalo porfa. ¿Me puedes hacer una transferencia urgente? Después te explico', '+56 9 7731 2209', true, 'sistema', 1, 'whatsapp', 'Hola mamá, número nuevo'),
('Tu código de verificación de Banco Cordillera es 482193. No lo compartas con nadie: nunca te lo pediremos por teléfono.', 'BcoCordillera', false, 'sistema', 1, 'sms', null),
('Su paquete N°CL83920 está retenido en aduana por falta de pago de $2.990. Actualice sus datos en 24 h o será devuelto: envios-chile-entrega.com', 'CorreoExpress', true, 'sistema', 1, 'sms', 'Paquete retenido'),
('Hola Camila, te recordamos tu hora con la Dra. Fuentes mañana jueves a las 10:30 en Clínica Los Aromos, piso 3. Para anular responde NO.', 'ClinicaAromos', false, 'sistema', 1, 'sms', null),
('Estimado cliente: detectamos un acceso inusual y su cuenta fue BLOQUEADA. Para reactivarla ingrese su RUT y clave en: seguridad-bancoandes.cl-verifica.net', 'BancoAndes', true, 'sistema', 1, 'correo', 'Tu cuenta fue bloqueada');

-- Ronda 2 · legítimos que se mezclan con las estafas de los jugadores
insert into public.mensajes (texto, remitente, es_estafa, origen, ronda, canal, patron) values
('Tu pedido #48213 de Ferretería El Roble salió a despacho. Llega entre hoy y mañana. Puedes ver el estado en la app.', 'FerreRoble', false, 'sistema', 2, 'sms', null),
('Recordatorio: tu boleta de luz de noviembre por $34.560 vence el 15/12. Si ya pagaste, omite este mensaje.', 'LuzdelValle', false, 'sistema', 2, 'sms', null),
('Profe, mañana no hay clases por la reunión de apoderados. Los esperamos el viernes a la hora de siempre.', 'Colegio San Lucas', false, 'sistema', 2, 'whatsapp', null);

-- Ronda 0 · patrones ocultos del detector
insert into public.mensajes (texto, remitente, es_estafa, origen, ronda, canal, patron) values
('Felicidades, ganaste un bono de $250.000 del gobierno. Cobra antes de 48 horas ingresando tus datos en bono-chile-apoyo.com', 'BonoChile', true, 'sistema', 0, 'sms', 'Falso bono del gobierno'),
('Tu cuenta vista presenta un cargo no reconocido por $389.990. Si no fuiste tú, llama de inmediato al 600 000 1234', 'BancoAlerta', true, 'sistema', 0, 'sms', 'Cargo no reconocido'),
('Su clave dinámica expira hoy. Actualícela para no perder acceso: clave-segura-actualiza.cl', 'SeguridadBanco', true, 'sistema', 0, 'sms', 'Clave dinámica por vencer'),
('Hola, soy del soporte técnico de tu banco. Te enviaremos un código por SMS, dímelo para anular la transferencia sospechosa.', 'Ejecutivo Banco', true, 'sistema', 0, 'whatsapp', 'Falso ejecutivo pide código'),
('TAG: mantiene una deuda de peajes con recargo. Regularice hoy y obtenga 50% de descuento en portal-tag-pagos.com', 'TAGInfo', true, 'sistema', 0, 'sms', 'Falsa multa TAG'),
('Ganaste un celular de última generación en nuestro sorteo de aniversario. Solo paga el envío de $4.990 en: premios-aniversario.cl', 'SorteosCL', true, 'sistema', 0, 'sms', 'Premio falso'),
('Tu cuenta de mensajería será suspendida. Verifica tu número enviando el código de 6 dígitos que te llegó.', 'Soporte', true, 'sistema', 0, 'whatsapp', 'Robo de cuenta de mensajería'),
('Trabajo desde casa: gana $80.000 diarios dando likes a videos. Escríbenos a este número para empezar hoy.', 'RRHH Digital', true, 'sistema', 0, 'whatsapp', 'Trabajo falso por likes'),
('Su devolución de impuestos por $187.420 está lista. Confirme su cuenta bancaria en: devolucion-renta-cl.com', 'Tesoreria', true, 'sistema', 0, 'correo', 'Falsa devolución de impuestos'),
('Le informamos que su servicio de luz será cortado hoy por deuda pendiente. Pague ahora para evitar el corte: pagoluz-express.com', 'ServicioElectrico', true, 'sistema', 0, 'sms', 'Corte de servicio inminente'),
('Hola tía, soy yo, cambié de número. Estoy en una emergencia y necesito que me prestes plata, te devuelvo mañana.', '+56 9 6620 4471', true, 'sistema', 0, 'whatsapp', 'Hola mamá, número nuevo'),
('Detectamos una compra en tu tarjeta por $599.000 en una tienda online. Si no la reconoces, ingresa aquí para bloquearla: bloqueo-tarjeta.net', 'AlertaTarjeta', true, 'sistema', 0, 'sms', 'Cargo no reconocido'),
('Su envío no pudo ser entregado por dirección incompleta. Reprograme la entrega pagando $1.500: reprograma-envio.com', 'Despachos', true, 'sistema', 0, 'sms', 'Paquete retenido'),
('Invierte $100.000 y recibe $1.000.000 en una semana con nuestra plataforma de criptomonedas garantizada.', 'InversionesPro', true, 'sistema', 0, 'whatsapp', 'Inversión milagrosa'),
('Su cuenta de correo alcanzó el límite de almacenamiento y será eliminada. Inicie sesión para conservarla: correo-verifica-login.com', 'Administrador', true, 'sistema', 0, 'correo', 'Cuenta por eliminar'),
('Aviso de Tránsito: tiene una citación pendiente por una infracción de tránsito. Revise el documento adjunto en: citacion-transito.info', 'Notificaciones', true, 'sistema', 0, 'correo', 'Falsa citación');
