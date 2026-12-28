import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import {
  celularParaWhatsapp,
  ETIQUETA_MEDIO_CONTACTO,
  marcaCoordinado,
  MEDIOS_CONTACTO,
  type MedioContacto,
  mensajeCita,
  RESULTADOS_CONTACTO,
  type ResultadoContacto,
} from '@citec/shared';
import { z } from 'zod';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import {
  filtroBase,
  Roles,
  ROLES_OPERACION,
  UsuarioActual,
  UsuarioSesion,
} from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { Prisma } from '../generated/prisma/client.js';
import { NotificacionesModule } from '../notificaciones/notificaciones.module.js';
import {
  NotificacionesService,
  TIPOS_NOTIFICACION,
} from '../notificaciones/notificaciones.service.js';
import { formatoDia } from '../notificaciones/plantillas.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { aDia, fechaDia, hoy } from '../tarifario/utiles.js';

/** Margen para relojes desfasados. */
const TOLERANCIA_FUTURO_MS = 5 * 60 * 1000;

const comentario = z
  .string()
  .trim()
  .max(500, 'Máximo 500 caracteres')
  .transform((v) => v || null)
  .nullish();

const registrarContacto = z
  .object({
    medio: z.enum(MEDIOS_CONTACTO, 'Indica el medio'),
    resultado: z.enum(RESULTADOS_CONTACTO, 'Indica el resultado'),
    /** Sin indicarla, ahora. */
    fecha: z.iso
      .datetime({ offset: true, message: 'La fecha no es válida' })
      .transform((v) => new Date(v))
      .refine(
        (v) => v.getTime() <= Date.now() + TOLERANCIA_FUTURO_MS,
        'La fecha no puede ser posterior a ahora',
      )
      .optional(),
    comentario,
    fechaCita: fechaDia.nullish(),
  })
  .refine((v) => v.resultado !== 'CONFIRMA' || !!v.fechaCita, {
    path: ['fechaCita'],
    message: 'Indica el día que confirmó el cliente',
  });
type RegistrarContacto = z.infer<typeof registrarContacto>;

const enviarCorreo = z.object({
  mensaje: z
    .string()
    .trim()
    .min(10, 'Escribe el mensaje')
    .max(2000, 'El mensaje no puede pasar de 2000 caracteres'),
});
type EnviarCorreo = z.infer<typeof enviarCorreo>;

const seleccionContacto = {
  id: true,
  fecha: true,
  medio: true,
  resultado: true,
  comentario: true,
  fechaCita: true,
  registradoPor: { select: { id: true, nombre: true } },
} as const satisfies Prisma.ContactoClienteSelect;

const presentar = <T extends { fechaCita: Date | null }>(c: T) => ({
  ...c,
  fechaCita: c.fechaCita && aDia(c.fechaCita),
});

const seleccionServicio = {
  id: true,
  codigoActa: true,
  estado: true,
  anuladoEn: true,
  coordinadoConCliente: true,
  actividad: { select: { nombre: true } },
  instalacion: {
    select: {
      razonSocial: true,
      contactoNombre: true,
      contactoTelefono: true,
      contactoCorreo: true,
      requisitosAcceso: true,
    },
  },
} as const satisfies Prisma.ServicioSelect;

/** Contacto con el cliente para coordinar la visita (REQ-117). */
@Injectable()
export class ContactoClienteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly notificaciones: NotificacionesService,
  ) {}

  /** Lo que se necesita para contactar al cliente: sus datos, el mensaje propuesto y lo hecho. */
  async leer(servicioId: number, usuario: UsuarioSesion) {
    const servicio = await this.exigir(this.prisma, servicioId, usuario);
    const [dias, contactos, correoNoDisponible] = await Promise.all([
      this.prisma.servicioDia.findMany({
        where: {
          servicioId,
          estado: { in: ['PROGRAMADO', 'REPROGRAMADO'] },
          fecha: { gte: hoy() },
        },
        orderBy: { fecha: 'asc' },
        select: { fecha: true, horaInicio: true },
      }),
      this.prisma.contactoCliente.findMany({
        where: { servicioId },
        orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
        select: seleccionContacto,
      }),
      this.notificaciones.porQueNoSePuedeEnviar(TIPOS_NOTIFICACION.CITA_CLIENTE),
    ]);
    const { contactoNombre, contactoTelefono, contactoCorreo, requisitosAcceso, razonSocial } =
      servicio.instalacion;
    return {
      nombre: contactoNombre,
      telefono: contactoTelefono,
      celular: celularParaWhatsapp(contactoTelefono),
      correo: contactoCorreo,
      requisitosAcceso,
      proximoDia: dias[0] ? aDia(dias[0].fecha) : null,
      mensaje: mensajeCita({
        razonSocial,
        actividad: servicio.actividad.nombre,
        dias: dias.map((d) => aDia(d.fecha)),
        horaInicio: dias[0]?.horaInicio ?? null,
        requisitosAcceso,
      }),
      correoNoDisponible,
      contactos: contactos.map(presentar),
    };
  }

  async registrar(servicioId: number, datos: RegistrarContacto, autor: UsuarioSesion) {
    return this.prisma.$transaction((tx) => this.registrarEnTx(tx, servicioId, datos, autor));
  }

  /** Envía el mensaje al correo de contacto de la instalación y lo deja registrado. */
  async enviarCorreo(servicioId: number, datos: EnviarCorreo, autor: UsuarioSesion) {
    const servicio = await this.exigir(this.prisma, servicioId, autor);
    this.exigirAbierto(servicio);
    const correo = servicio.instalacion.contactoCorreo;
    if (!correo) {
      throw new BadRequestException('Registra el correo de contacto de la instalación');
    }
    // El correo sale de una casilla automática: se le dice a quién responder.
    const persona = await this.prisma.usuario.findUnique({
      where: { id: autor.id },
      select: { nombre: true, correo: true },
    });
    const resultado = await this.notificaciones.enviarAhora({
      clave: `CITA_CLIENTE:${servicioId}:${Date.now()}`,
      tipo: TIPOS_NOTIFICACION.CITA_CLIENTE,
      asunto: `Visita de mantenimiento a su instalación de GLP: ${servicio.instalacion.razonSocial}`,
      parrafos: [
        ...datos.mensaje.split(/\n{2,}/),
        persona?.correo
          ? `Para responder, escriba a ${persona.nombre}: ${persona.correo}`
          : 'Para responder, comuníquese con su contacto de CITEC.',
      ],
      destinatarios: [correo],
      entidad: 'Servicio',
      entidadId: servicioId,
    });
    if (!resultado.enviado) {
      throw new ConflictException(`No se envió el correo. ${resultado.motivo}.`);
    }
    return this.prisma.$transaction((tx) =>
      this.registrarEnTx(
        tx,
        servicioId,
        { medio: 'CORREO', resultado: 'MENSAJE_ENVIADO', comentario: `Enviado a ${correo}` },
        autor,
      ),
    );
  }

  private async registrarEnTx(
    tx: Tx,
    servicioId: number,
    datos: RegistrarContacto & { medio: MedioContacto; resultado: ResultadoContacto },
    autor: UsuarioSesion,
  ) {
    const servicio = await this.exigir(tx, servicioId, autor);
    this.exigirAbierto(servicio);
    const contacto = await tx.contactoCliente.create({
      data: {
        servicioId,
        medio: datos.medio,
        resultado: datos.resultado,
        fecha: datos.fecha ?? new Date(),
        comentario: datos.comentario ?? null,
        fechaCita: datos.resultado === 'CONFIRMA' ? datos.fechaCita! : null,
        registradoPorId: autor.id,
      },
      select: seleccionContacto,
    });
    await this.bitacora.registrar(
      {
        entidad: 'ContactoCliente',
        entidadId: contacto.id,
        accion: 'CREAR',
        despues: { servicioId, ...presentar(contacto) },
        usuarioId: autor.id,
      },
      tx,
    );
    const marca = marcaCoordinado(datos.resultado);
    if (marca !== null) {
      await tx.servicio.update({
        where: { id: servicioId },
        data: { coordinadoConCliente: marca },
      });
      const medio = ETIQUETA_MEDIO_CONTACTO[datos.medio].toLowerCase();
      await tx.historialServicio.create({
        data: {
          servicioId,
          tipo: 'CONTACTO',
          comentario: marca
            ? `El cliente confirmó la cita del ${formatoDia(contacto.fechaCita!)} (${medio})`
            : `El cliente pidió otra fecha (${medio})${contacto.comentario ? `: ${contacto.comentario}` : ''}`,
          antes: { coordinadoConCliente: servicio.coordinadoConCliente },
          despues: { coordinadoConCliente: marca },
          usuarioId: autor.id,
        },
      });
    }
    return presentar(contacto);
  }

  private async exigir(db: PrismaService | Tx, servicioId: number, usuario: UsuarioSesion) {
    const servicio = await db.servicio.findFirst({
      where: { id: servicioId, ...filtroBase(usuario) },
      select: seleccionServicio,
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    return servicio;
  }

  private exigirAbierto(servicio: { estado: string; anuladoEn: Date | null }) {
    if (servicio.anuladoEn || ['EJECUTADO', 'CANCELADO'].includes(servicio.estado)) {
      throw new ConflictException('El servicio está cerrado: ya no hay una cita por coordinar');
    }
  }
}

@Controller('servicios/:id/contactos')
export class ContactoClienteController {
  constructor(private readonly contacto: ContactoClienteService) {}

  @Get()
  leer(@Param('id', ParseIntPipe) id: number, @UsuarioActual() usuario: UsuarioSesion) {
    return this.contacto.leer(id, usuario);
  }

  @Post()
  @Roles(...ROLES_OPERACION)
  registrar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(registrarContacto)) datos: RegistrarContacto,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.contacto.registrar(id, datos, autor);
  }

  @Post('correo')
  @Roles(...ROLES_OPERACION)
  enviarCorreo(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(enviarCorreo)) datos: EnviarCorreo,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.contacto.enviarCorreo(id, datos, autor);
  }
}

@Module({
  imports: [NotificacionesModule],
  controllers: [ContactoClienteController],
  providers: [ContactoClienteService],
})
export class ContactoClienteModule {}
