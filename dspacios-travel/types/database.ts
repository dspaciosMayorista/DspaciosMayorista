// Generado manualmente a partir del schema en supabase/migrations/
// Para regenerar desde la BD: supabase gen types typescript --project-id sbqvrckukbjzhtzqpyzg

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      salidas_dinamicas: {
        Row: {
          id: number; paquete_id: number; aerolinea: string | null; ruta: string | null; origen: string | null;
          fecha_ida: string; fecha_regreso: string | null;
          hora_salida_ida: string | null; hora_llegada_ida: string | null; hora_salida_reg: string | null; hora_llegada_reg: string | null;
          valor_tiquete: number; aplica_mk: boolean; ta: number; fee_infante: number;
          compra_inicio: string | null; compra_fin: string | null; activo: boolean; notas: string | null; orden: number; created_at: string;
          // Migración 227 (#63): vínculo a un vuelo de Empaquetados sin record (NULL = salida manual) y moneda
          // acreditada de tiquete/TA/fee de la salida MANUAL; la VINCULADA copia la de su vuelo de Empaquetados (COP o USD, migración 230).
          empaquetado_id: number | null; moneda: string;
        };
        Insert: {
          id?: number; paquete_id: number; aerolinea?: string | null; ruta?: string | null; origen?: string | null;
          fecha_ida: string; fecha_regreso?: string | null;
          hora_salida_ida?: string | null; hora_llegada_ida?: string | null; hora_salida_reg?: string | null; hora_llegada_reg?: string | null;
          valor_tiquete?: number; aplica_mk?: boolean; ta?: number; fee_infante?: number;
          compra_inicio?: string | null; compra_fin?: string | null; activo?: boolean; notas?: string | null; orden?: number; created_at?: string;
          empaquetado_id?: number | null; moneda?: string;
        };
        Update: Partial<Database["public"]["Tables"]["salidas_dinamicas"]["Insert"]>;
        Relationships: [];
      };
      auditoria: {
        Row: {
          id: number;
          creado_en: string;
          actor_id: string | null;
          actor_email: string | null;
          actor_nombre: string | null;
          actor_rol: string | null;
          accion: string;
          tabla: string;
          registro_id: string | null;
          antes: Json | null;
          despues: Json | null;
          cambios: Json | null;
          tenant: string;
        };
        Insert: {
          id?: number;
          creado_en?: string;
          actor_id?: string | null;
          actor_email?: string | null;
          actor_nombre?: string | null;
          actor_rol?: string | null;
          accion: string;
          tabla: string;
          registro_id?: string | null;
          antes?: Json | null;
          despues?: Json | null;
          cambios?: Json | null;
        };
        Update: {
          id?: number;
          creado_en?: string;
          actor_id?: string | null;
          actor_email?: string | null;
          actor_nombre?: string | null;
          actor_rol?: string | null;
          accion?: string;
          tabla?: string;
          registro_id?: string | null;
          antes?: Json | null;
          despues?: Json | null;
          cambios?: Json | null;
        };
        Relationships: [];
      };
      usuarios: {
        Row: {
          id: string;
          email: string;
          nombre: string;
          rol: Database["public"]["Enums"]["rol_usuario"];
          activo: boolean;
          fecha_registro: string;
          escala_id: number | null;
          aplica_retencion: boolean;
          agencia_id: string | null;
          pct_comision: number | null;
          tenant: string;
          // Migración 143: ficha del catálogo `aliados` a la que corresponde
          // este login B2B. Se escribe al APROBAR el registro, nunca solo.
          aliado_id: number | null;
          // Migración 193: única puerta del respaldo legacy por NOMBRE. Nace
          // false; solo se concede explícitamente (nunca al registrarse/aprobar).
          acceso_legacy_nombre: boolean;
        };
        Insert: {
          id?: string;
          email: string;
          nombre: string;
          rol?: Database["public"]["Enums"]["rol_usuario"];
          activo?: boolean;
          fecha_registro?: string;
          escala_id?: number | null;
          aplica_retencion?: boolean;
          agencia_id?: string | null;
          pct_comision?: number | null;
          tenant?: string;
          aliado_id?: number | null;
          acceso_legacy_nombre?: boolean;
        };
        Update: {
          id?: string;
          email?: string;
          nombre?: string;
          rol?: Database["public"]["Enums"]["rol_usuario"];
          activo?: boolean;
          fecha_registro?: string;
          agencia_id?: string | null;
          pct_comision?: number | null;
          tenant?: string;
          aliado_id?: number | null;
          acceso_legacy_nombre?: boolean;
        };
        Relationships: [];
      };
      asesores: {
        Row: {
          id: number;
          nombre: string;
          email: string | null;
          rol: string | null;
          pct_comision_base: number;
          pct_sobre_meta: number;
          meta_mensual: number;
          activo: boolean;
          created_at: string;
          escala_id: number | null;
          aplica_retencion: boolean;
        };
        Insert: {
          id?: number;
          nombre: string;
          email?: string | null;
          rol?: string | null;
          pct_comision_base?: number;
          pct_sobre_meta?: number;
          meta_mensual?: number;
          activo?: boolean;
          created_at?: string;
          escala_id?: number | null;
          aplica_retencion?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["asesores"]["Insert"]>;
        Relationships: [];
      };
      proveedores: {
        Row: {
          id: number;
          nombre: string;
          tipo: string | null;
          ciudad: string | null;
          contacto: string | null;
          aplica_retencion: boolean;
          pct_retencion: number;
          clasificacion: string;
          created_at: string;
        };
        Insert: {
          id?: number;
          nombre: string;
          tipo?: string | null;
          ciudad?: string | null;
          contacto?: string | null;
          aplica_retencion?: boolean;
          pct_retencion?: number;
          clasificacion?: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["proveedores"]["Insert"]>;
        Relationships: [];
      };
      proveedores_datos_sensibles: {
        Row: {
          proveedor_id: number;
          tenant: string;
          nit: string | null;
          razon_social: string | null;
          datos_pago: string | null;
          banco: string | null;
          tipo_cuenta: string | null;
          numero_cuenta: string | null;
          politica_reservas: string | null;
          voucher_contacto: string | null;
        };
        Insert: {
          proveedor_id: number;
          tenant: string;
          nit?: string | null;
          razon_social?: string | null;
          datos_pago?: string | null;
          banco?: string | null;
          tipo_cuenta?: string | null;
          numero_cuenta?: string | null;
          politica_reservas?: string | null;
          voucher_contacto?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["proveedores_datos_sensibles"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "proveedores_datos_sensibles_proveedor_id_fkey";
            columns: ["proveedor_id"];
            isOneToOne: false;
            referencedRelation: "proveedores";
            referencedColumns: ["id"];
          },
        ];
      };
      aliados: {
        Row: {
          id: number;
          nombre: string;
          nit: string | null;
          contacto: string | null;
          email: string | null;
          telefono: string | null;
          aplica_retencion: boolean;
          pct_retencion: number;
          created_at: string;
          tipo: string;
          pct_comision: number | null;
          tipo_documento: string;
          direccion: string | null;
          banco: string | null;
          tipo_cuenta: string | null;
          numero_cuenta: string | null;
          // Migración 238 (#102): un aliado inactivo no se puede cotizar como beneficiario de una venta B2B asistida.
          activo: boolean;
        };
        Insert: {
          id?: number;
          nombre: string;
          nit?: string | null;
          contacto?: string | null;
          email?: string | null;
          telefono?: string | null;
          aplica_retencion?: boolean;
          pct_retencion?: number;
          created_at?: string;
          tipo?: string;
          pct_comision?: number | null;
          tipo_documento?: string;
          direccion?: string | null;
          banco?: string | null;
          tipo_cuenta?: string | null;
          numero_cuenta?: string | null;
          activo?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["aliados"]["Insert"]>;
        Relationships: [];
      };
      parametros_tributarios: {
        Row: {
          id: number;
          parametro: string;
          valor: number;
          base_calculo: string | null;
          descripcion: string | null;
          updated_at: string;
        };
        Insert: {
          id?: number;
          parametro: string;
          valor: number;
          base_calculo?: string | null;
          descripcion?: string | null;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["parametros_tributarios"]["Insert"]>;
        Relationships: [];
      };
      ventas: {
        Row: {
          numero_contrato: string;
          fecha_venta: string;
          asesor: string | null;
          canal: string | null;
          tipo_cliente: string | null;
          cliente: string;
          destino: string | null;
          tipo_paquete: string | null;
          fecha_salida: string | null;
          fecha_regreso: string | null;
          pax: number;
          hotel: string | null;
          aerolinea: string | null;
          receptivo: string | null;
          asistencia: string | null;
          otros_proveedores: string | null;
          precio_venta: number;
          impuesto: number;
          costo_hotel: number;
          costo_aereo: number;
          costo_receptivo: number;
          costo_asistencia: number;
          otros_costos: number;
          estado: string;
          observaciones: string | null;
          facturado: boolean;
          moneda: string;
          trm_contrato: number | null;
          tenant: string;
          numero_documento: string | null;
          fecha_emision: string | null;
          cliente_documento: string | null;
          cliente_telefono: string | null;
          cliente_direccion: string | null;
          asistencia_medica: boolean;
          plan_nombre: string | null;
          tours_traslados: string | null;
          asesor_firma_nombre: string | null;
          asesor_firma_cargo: string | null;
          asesor_firma_cc: string | null;
          asesor_firma_tel: string | null;
          cliente_email: string | null;
          plazo: string | null;
          tipo_asesor: string | null;
          agencia_nombre: string | null;
          agencia_asesor: string | null;
          freelance_nombre: string | null;
          paquete_armado_id: number | null;
          bloqueo_ref_id: number | null;
          // Migración 156: vínculo fuerte y nullable con el Empaquetado de
          // origen (excluyente con bloqueo_ref_id — CHECK en la BD).
          empaquetado_ref_id: number | null;
          share_token: string;
          b2b_usuario_id: string | null;
          // Migración 143: vínculo fuerte con el catálogo `aliados`.
          aliado_id: number | null;
          modo_compra: string | null;
          comision_b2b: number | null;
          comision_estado: string | null;
          recobro_total: number | null;
          recobro_empresa: number | null;
          recobro_aliado: number | null;
          // Migración 164: back-link UNIQUE nullable — UN SOLO contrato por
          // cotización convertida (los pagos previos a abonos la llenan).
          cotizacion_id: number | null;
          // Migración 172 — estado TÉCNICO de la escritura financiera
          // (costos+CxP), NUNCA el estado comercial (esa es `estado`).
          // Default 'completo'; solo reservarDesdeTarifarioInterno/
          // convertirCotizacionCarrito lo insertan en 'pendiente'.
          financiero_estado: string;
          // Migración 227 (#63): aceptación de oferta COP con TRM que respalda este contrato (NULL = contrato de siempre).
          aceptacion_63_id: number | null;
          // Migración 287: ticket transitorio de reserva de consecutivo (siempre NULL tras el INSERT).
          reserva_token: string | null;
          // Migración 284 (#75): identidad inmutable del contrato (única por vida; se conserva al renumerar) y si nació de un número reutilizado.
          contrato_uid: string;
          nacio_de_reuso: boolean;
          // Migración 235 (#90 F): moneda de COBRO (NULL = se cobra en `moneda`). Si difiere de `moneda`, `total_cobro` es el total a cobrar
          // (precio_venta convertido UNA vez con `trm_cobro`, congelado). Léelo siempre con `cobroDeVenta` (lib/finanzas/cobro.ts).
          moneda_cobro: string | null;
          trm_cobro: number | null;
          total_cobro: number | null;
          // Migración 238 (#102): cotización de carrito de la que nació este contrato en una venta B2B asistida y clave de su grupo (destino, o
          // `__sin_destino__`). Índice único parcial: una cotización convierte UNA vez cada grupo (doble envío simultáneo). NULL = contrato de siempre.
          cotizacion_origen_id: number | null;
          grupo_conversion: string | null;
          // Migración 239 (#102): titular de la reserva cuando el cliente comercial del contrato es el aliado (venta NETO asistida). NULL en el resto.
          titular_nombre: string | null;
          titular_documento: string | null;
          titular_telefono: string | null;
          titular_email: string | null;
          // Migración 240 (#40): tipo del documento del cliente (catálogo de personas); NULL = no se eligió.
          cliente_tipo_documento: string | null;
          // Migración 241 (#40 E2): tipo del documento del titular de la reserva (NETO); NULL = no aplica / no se eligió.
          titular_tipo_documento: string | null;
          financiero_actualizado_en: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          numero_contrato: string;
          fecha_venta?: string;
          asesor?: string | null;
          canal?: string | null;
          tipo_cliente?: string | null;
          cliente: string;
          destino?: string | null;
          tipo_paquete?: string | null;
          fecha_salida?: string | null;
          fecha_regreso?: string | null;
          pax?: number;
          hotel?: string | null;
          aerolinea?: string | null;
          receptivo?: string | null;
          asistencia?: string | null;
          otros_proveedores?: string | null;
          precio_venta?: number;
          impuesto?: number;
          costo_hotel?: number;
          costo_aereo?: number;
          costo_receptivo?: number;
          costo_asistencia?: number;
          otros_costos?: number;
          estado?: string;
          observaciones?: string | null;
          facturado?: boolean;
          moneda?: string;
          trm_contrato?: number | null;
          tenant?: string;
          numero_documento?: string | null;
          fecha_emision?: string | null;
          cliente_documento?: string | null;
          cliente_telefono?: string | null;
          cliente_direccion?: string | null;
          asistencia_medica?: boolean;
          plan_nombre?: string | null;
          tours_traslados?: string | null;
          asesor_firma_nombre?: string | null;
          asesor_firma_cargo?: string | null;
          asesor_firma_cc?: string | null;
          asesor_firma_tel?: string | null;
          cliente_email?: string | null;
          plazo?: string | null;
          tipo_asesor?: string | null;
          agencia_nombre?: string | null;
          agencia_asesor?: string | null;
          freelance_nombre?: string | null;
          paquete_armado_id?: number | null;
          bloqueo_ref_id?: number | null;
          empaquetado_ref_id?: number | null;
          share_token?: string;
          b2b_usuario_id?: string | null;
          aliado_id?: number | null;
          modo_compra?: string | null;
          comision_b2b?: number | null;
          comision_estado?: string | null;
          recobro_total?: number | null;
          recobro_empresa?: number | null;
          recobro_aliado?: number | null;
          cotizacion_id?: number | null;
          financiero_estado?: string;
          aceptacion_63_id?: number | null;
          // Migración 287: ticket TRANSITORIO de una reserva de consecutivo DTM reutilizado; el trigger lo valida y lo deja en NULL (nunca persiste).
          reserva_token?: string | null;
          contrato_uid?: string;
          nacio_de_reuso?: boolean;
          moneda_cobro?: string | null;
          trm_cobro?: number | null;
          total_cobro?: number | null;
          cotizacion_origen_id?: number | null;
          grupo_conversion?: string | null;
          titular_nombre?: string | null;
          titular_documento?: string | null;
          titular_telefono?: string | null;
          titular_email?: string | null;
          cliente_tipo_documento?: string | null;
          titular_tipo_documento?: string | null;
          financiero_actualizado_en?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["ventas"]["Insert"]>;
        Relationships: [];
      };
      // Migración 227 (#63, E/F/G). PRIVADAS (RLS sin policies): solo el servidor con service_role las lee; nunca el navegador.
      p63_oferta: {
        Row: {
          id: number;
          cotizacion_id: number;
          tenant: string;
          paquete_id: number;
          salida_id: number | null;
          trm: number | null;
          rev_fuente: number;
          rev_publicada: number | null;
          gen_publicada: number | null;
          rev_costos: number;
          huella: string;
          huella_financiera: string;
          snapshot: Json;
          estado: "abierta" | "aceptada";
          creada_en: string;
          actualizada_en: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      p63_aceptacion: {
        Row: {
          id: number;
          oferta_id: number;
          cotizacion_id: number;
          tenant: string;
          numero_contrato: string;
          usuario_id: string | null;
          fecha_negocio: string;
          snapshot: Json;
          estado: "preparada" | "materializando" | "completa" | "descartada";
          error: string | null;
          creada_en: string;
          actualizada_en: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      // Migración 288 (#75): obligaciones PREVISTAS de un contrato pendiente (no exigibles); se materializan una vez al confirmar. Solo service_role.
      contrato_obligaciones_previstas: {
        Row: { id: number; numero_contrato: string; clase: "cxp"; clave: string; payload: Json; creado_en: string; materializada_en: string | null };
        Insert: { id?: number; numero_contrato: string; clase: "cxp"; clave: string; payload: Json; creado_en?: string; materializada_en?: string | null };
        Update: { id?: number; numero_contrato?: string; clase?: "cxp"; clave?: string; payload?: Json; creado_en?: string; materializada_en?: string | null };
        Relationships: [];
      };
      contrato_financiero_pendiente: {
        Row: {
          numero_contrato: string;
          tenant: string;
          costos: Json;
          cxp: Json;
          intentos: number;
          creado_en: string;
          ultimo_intento_en: string | null;
          ultimo_error: string | null;
          // Migración 285 (#75): identidad del contrato conservada desde la creación (el cron declara ESTA, no la vigente).
          contrato_uid: string | null;
        };
        Insert: {
          numero_contrato: string;
          tenant: string;
          costos?: Json;
          cxp?: Json;
          intentos?: number;
          creado_en?: string;
          ultimo_intento_en?: string | null;
          ultimo_error?: string | null;
          contrato_uid?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["contrato_financiero_pendiente"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "contrato_financiero_pendiente_numero_contrato_fkey";
            columns: ["numero_contrato"];
            isOneToOne: true;
            referencedRelation: "ventas";
            referencedColumns: ["numero_contrato"];
          },
        ];
      };
      abonos: {
        Row: {
          id: number;
          numero_contrato: string;
          cliente: string | null;
          fecha_abono: string;
          valor_abono: number;
          monto_cop: number | null;
          trm: number | null;
          /** #126 (migración 312): moneda en que llegó el dinero; USD = dólares recibidos (monto_cop es su equivalente contable); NULL = abono previo, se lee como pesos recibidos. */
          moneda_pago: string | null;
          tenant: string;
          forma_pago: string | null;
          referencia: string | null;
          recibido_por: string | null;
          comprobante: string | null;
          observacion: string | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          numero_contrato: string;
          cliente?: string | null;
          fecha_abono?: string;
          valor_abono: number;
          monto_cop?: number | null;
          trm?: number | null;
          moneda_pago?: string | null;
          tenant?: string;
          forma_pago?: string | null;
          referencia?: string | null;
          recibido_por?: string | null;
          comprobante?: string | null;
          observacion?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["abonos"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "abonos_numero_contrato_fkey";
            columns: ["numero_contrato"];
            referencedRelation: "ventas";
            referencedColumns: ["numero_contrato"];
          }
        ];
      };
      agencias: {
        Row: {
          tenant: string;
          razon_social: string | null;
          nombre_comercial: string | null;
          nit: string | null;
          dv: string | null;
          rnt: string | null;
          direccion: string | null;
          ciudad: string | null;
          correo: string | null;
          telefono: string | null;
          actividad_economica: string | null;
          responsabilidades: string | null;
          representante_legal: string | null;
          factura_electronica: boolean;
          banco: string | null;
          tipo_cuenta: string | null;
          numero_cuenta: string | null;
          updated_at: string;
        };
        Insert: {
          tenant: string;
          razon_social?: string | null;
          nombre_comercial?: string | null;
          nit?: string | null;
          dv?: string | null;
          rnt?: string | null;
          direccion?: string | null;
          ciudad?: string | null;
          correo?: string | null;
          telefono?: string | null;
          actividad_economica?: string | null;
          responsabilidades?: string | null;
          representante_legal?: string | null;
          factura_electronica?: boolean;
          banco?: string | null;
          tipo_cuenta?: string | null;
          numero_cuenta?: string | null;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["agencias"]["Insert"]>;
        Relationships: [];
      };
      contrato_facturacion: {
        Row: {
          numero_contrato: string;
          irt: number;
          ingreso_propio: number;
          ingreso_exento: number;
          tipo_exento: string | null;
          lleva_iva: boolean;
          observacion: string | null;
          dian_emitida: boolean;
          dian_fecha: string | null;
          updated_at: string;
        };
        Insert: {
          numero_contrato: string;
          irt?: number;
          ingreso_propio?: number;
          ingreso_exento?: number;
          tipo_exento?: string | null;
          lleva_iva?: boolean;
          observacion?: string | null;
          dian_emitida?: boolean;
          dian_fecha?: string | null;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["contrato_facturacion"]["Insert"]>;
        Relationships: [];
      };
      pe_empleados: {
        Row: {
          id: number;
          nombre: string;
          tipo: string;
          salario: number;
          auxilio: boolean;
          riesgo: string;
          declarante: boolean;
          contrato_path: string | null;
          contrato_nombre: string | null;
          activo: boolean;
          tenant: string;
          created_at: string;
        };
        Insert: {
          id?: number;
          nombre: string;
          tipo?: string;
          salario?: number;
          auxilio?: boolean;
          riesgo?: string;
          declarante?: boolean;
          contrato_path?: string | null;
          contrato_nombre?: string | null;
          activo?: boolean;
          tenant?: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["pe_empleados"]["Insert"]>;
        Relationships: [];
      };
      contabilidad_movimientos: {
        Row: {
          id: number;
          fecha: string;
          tipo: string;
          concepto: string;
          tercero: string | null;
          categoria: string | null;
          medio_pago: string | null;
          valor: number;
          comprobante: string | null;
          observacion: string | null;
          tenant: string;
          created_at: string;
        };
        Insert: {
          id?: number;
          fecha?: string;
          tipo?: string;
          concepto: string;
          tercero?: string | null;
          categoria?: string | null;
          medio_pago?: string | null;
          valor?: number;
          comprobante?: string | null;
          observacion?: string | null;
          tenant?: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["contabilidad_movimientos"]["Insert"]>;
        Relationships: [];
      };
      conciliacion_extracto: {
        Row: {
          id: number; fecha: string; descripcion: string | null; valor: number;
          saldo: number | null; periodo: string; cuenta: string | null; tenant: string;
          conciliacion_id: number | null; created_at: string;
        };
        Insert: {
          id?: number; fecha: string; descripcion?: string | null; valor: number;
          saldo?: number | null; periodo: string; cuenta?: string | null; tenant?: string;
          conciliacion_id?: number | null; created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["conciliacion_extracto"]["Insert"]>;
        Relationships: [];
      };
      conciliacion: {
        Row: { id: number; nota: string | null; total: number; tenant: string; created_at: string };
        Insert: { id?: number; nota?: string | null; total?: number; tenant?: string; created_at?: string };
        Update: Partial<Database["public"]["Tables"]["conciliacion"]["Insert"]>;
        Relationships: [];
      };
      conciliacion_sistema: {
        Row: {
          id: number; conciliacion_id: number; ref: string;
          descripcion: string | null; fecha: string | null; valor: number; created_at: string;
          numero_contrato: string | null;
        };
        Insert: {
          id?: number; conciliacion_id: number; ref: string;
          descripcion?: string | null; fecha?: string | null; valor: number; created_at?: string;
          numero_contrato?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["conciliacion_sistema"]["Insert"]>;
        Relationships: [];
      };
      pe_costos: {
        Row: {
          id: number;
          concepto: string;
          categoria: string | null;
          clasificacion: string;
          valor: number;
          activo: boolean;
          tenant: string;
          created_at: string;
        };
        Insert: {
          id?: number;
          concepto: string;
          categoria?: string | null;
          clasificacion?: string;
          valor?: number;
          activo?: boolean;
          tenant?: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["pe_costos"]["Insert"]>;
        Relationships: [];
      };
      cuentas_por_pagar: {
        Row: {
          id: number;
          numero_contrato: string;
          proveedor: string | null;
          tipo_proveedor: string | null;
          servicio: string | null;
          // Migración 170: servicio del catálogo que originó esta CxP.
          // NULL = hotel/aéreo, manual, o anterior a la 170. Única llave
          // válida para reconciliar CxP de servicios (nunca por nombre).
          servicio_id: number | null;
          // 264/265 (provisionales, sin aplicar): alcance vendido del traslado y línea de contrato_servicios que originó la CxP.
          alcance_traslado?: "llegada" | "salida" | "ida_regreso" | null;
          contrato_servicio_id?: number | null;
          fecha_obligacion: string | null;
          fecha_vencimiento: string | null;
          valor_total: number;
          aplica_retencion: boolean;
          pct_retencion: number;
          abono1: number | null;
          fecha_abono1: string | null;
          trm1: number | null;
          abono2: number | null;
          fecha_abono2: string | null;
          trm2: number | null;
          abono3: number | null;
          fecha_abono3: string | null;
          trm3: number | null;
          observaciones: string | null;
          tipo_facturacion: string | null;
          base_gravable: number | null;
          iva_proveedor: number | null;
          valor_irt: number | null;
          clasificacion: string;
          tenant: string;
          moneda: string;
          // Migración 227 (#63): equivalente en COP de una obligación del modo cop_trm_63 (moneda de origen USD),
          // congelado a la TRM del paquete. NULL en toda obligación de siempre.
          valor_cop_63: number | null;
          trm_63: number | null;
          // Migración 236 (#90 I): equivalente en COP de una CxP en USD del carrito, congelado a la TRM de COSTOS. NULL en toda obligación de siempre.
          valor_cop_costo: number | null;
          trm_costo: number | null;
          // Migración 227 (#63): obligación escrita por la RPC financiera desde una aceptación (protegida contra edición).
          aceptacion_63_id: number | null;
          obligacion_63: string | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          numero_contrato: string;
          proveedor?: string | null;
          tipo_proveedor?: string | null;
          servicio?: string | null;
          servicio_id?: number | null;
          valor_cop_63?: number | null;
          trm_63?: number | null;
          valor_cop_costo?: number | null;
          trm_costo?: number | null;
          aceptacion_63_id?: number | null;
          obligacion_63?: string | null;
          fecha_obligacion?: string | null;
          fecha_vencimiento?: string | null;
          valor_total?: number;
          aplica_retencion?: boolean;
          pct_retencion?: number;
          abono1?: number | null;
          fecha_abono1?: string | null;
          trm1?: number | null;
          abono2?: number | null;
          fecha_abono2?: string | null;
          trm2?: number | null;
          abono3?: number | null;
          fecha_abono3?: string | null;
          trm3?: number | null;
          observaciones?: string | null;
          tipo_facturacion?: string | null;
          base_gravable?: number | null;
          iva_proveedor?: number | null;
          valor_irt?: number | null;
          clasificacion?: string;
          tenant?: string;
          moneda?: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["cuentas_por_pagar"]["Insert"]>;
        Relationships: [];
      };
      retenciones_cxp: {
        Row: {
          id: number;
          cuenta_por_pagar_id: number;
          valor: number;
          base_gravable: number | null;
          fecha_practica: string;
          mes_declaracion: string;
          observaciones: string | null;
          tenant: string;
          created_at: string;
        };
        Insert: {
          id?: number;
          cuenta_por_pagar_id: number;
          valor: number;
          base_gravable?: number | null;
          fecha_practica: string;
          mes_declaracion: string;
          observaciones?: string | null;
          tenant?: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["retenciones_cxp"]["Insert"]>;
        Relationships: [];
      };
      meta_ventas_mensual: {
        Row: {
          id: number;
          tenant: string;
          periodo: string;
          moneda: string;
          valor: number;
          actualizado_por: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: number;
          tenant?: string;
          periodo: string;
          moneda?: string;
          valor: number;
          actualizado_por?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["meta_ventas_mensual"]["Insert"]>;
        Relationships: [];
      };
      contrato_soportes_pago: {
        Row: {
          id: number;
          numero_contrato: string;
          tenant: string;
          path: string;
          nombre_original: string;
          mime: string;
          size_bytes: number;
          sha256: string;
          subido_por: string;
          subido_en: string;
          vigente: boolean;
          reemplaza_id: number | null;
          retirado_en: string | null;
          retirado_por: string | null;
          motivo_retiro: "reemplazo" | "retiro" | "rechazo" | null;
          nota_retiro: string | null;
          archivado_en: string | null;
          /** 345: soporte rechazado que esta fila corrige. */
          corrige_id: number | null;
          /** 354: abono para el que este soporte quedó ACEPTADO como evidencia. No nulo bloquea retirar/reemplazar/rechazar/eliminar. */
          abono_id: number | null;
          aceptado_en: string | null;
          aceptado_por: string | null;
          /** 354: reserva de borrado real (paso 1 de soporte_eliminar_reclamar), ANTES de tocar Storage. */
          eliminacion_iniciada_en: string | null;
          eliminacion_por: string | null;
        };
        /** Solo lectura: se escribe únicamente con las funciones soporte_* (migración 281). */
        Insert: never;
        Update: never;
        Relationships: [];
      };
      /** 345/354: estado del correo al aliado por un soporte rechazado. Solo lectura: se escribe con soporte_rechazar / soporte_rechazo_aviso_*. */
      soporte_rechazo_aviso: {
        Row: {
          /** 354: identificador DURADERO — PK desde la 354 (antes la PK era soporte_id). El reintento opera por este id. */
          id: number;
          /** 354: nullable — queda NULL si el soporte original se eliminó (soporte_eliminar_cerrar). */
          soporte_id: number | null;
          estado: "pendiente" | "enviando" | "enviado" | "fallido" | "sin_destinatario";
          intentos: number;
          destinatarios: number | null;
          ultimo_intento_en: string | null;
          enviado_en: string | null;
          error: string | null;
          creado_en: string;
          /** 354: desnormalizados al nacer — sobreviven al borrado del soporte original. */
          tenant: string;
          /** 354: SOLO etiqueta histórica — nunca usar para resolver destinatarios/propiedad (el DTM puede reutilizarse, #75/287). */
          numero_contrato_al_rechazar: string;
          /** 354: identidad ESTABLE del contrato (284) al momento del rechazo — distingue de un contrato nuevo que reutilice el mismo DTM.
           * NULLABLE: un aviso histórico cuya identidad no se pudo demostrar en el backfill queda así para siempre (conservado, nunca
           * mostrado/reenviado — ver el gate en f354_destinatarios_rechazo y en avisosRechazoPortal). */
          contrato_uid: string | null;
          /** 354: identidad ORIGINAL del aliado, snapshot al momento del rechazo — nunca re-derivada de `ventas` después. */
          aliado_id: number | null;
          b2b_usuario_id: string | null;
          nombre_original: string;
          motivo: string;
          subido_por: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      avisos: {
        Row: {
          id: number;
          usuario_id: string;
          tipo: "soporte_pago_nuevo" | "soporte_pago_reemplazado" | "solicitud_contrato" | "programa_comision_sin_configurar" | "soporte_pago_rechazado";
          numero_contrato: string;
          soporte_id: number | null;
          creado_en: string;
          notificado_en: string | null;
          leido_en: string | null;
          archivado_en: string | null;
        };
        /** Solo lectura: se escribe únicamente con las funciones avisos_* / soporte_* (migración 281). */
        Insert: never;
        Update: never;
        Relationships: [];
      };
      cxp_pagos: {
        Row: {
          id: number;
          cuenta_por_pagar_id: number;
          fecha: string;
          valor: number;
          trm: number;
          tenant: string;
          created_at: string;
        };
        Insert: {
          id?: number;
          cuenta_por_pagar_id: number;
          fecha?: string;
          valor: number;
          trm?: number;
          tenant?: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["cxp_pagos"]["Insert"]>;
        Relationships: [];
      };
      puc_cuentas: {
        Row: {
          id: number;
          tenant: string;
          codigo: string;
          nombre: string;
          nivel: number;
          padre_id: number | null;
          naturaleza: string;
          permite_movimiento: boolean;
          activa: boolean;
          created_at: string;
        };
        Insert: {
          id?: number;
          tenant?: string;
          codigo: string;
          nombre: string;
          nivel: number;
          padre_id?: number | null;
          naturaleza: string;
          permite_movimiento?: boolean;
          activa?: boolean;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["puc_cuentas"]["Insert"]>;
        Relationships: [];
      };
      asientos_contables: {
        Row: {
          id: number;
          tenant: string;
          numero: number;
          fecha: string;
          descripcion: string;
          origen: string;
          referencia: string | null;
          usuario_email: string | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          tenant?: string;
          numero: number;
          fecha?: string;
          descripcion: string;
          origen?: string;
          referencia?: string | null;
          usuario_email?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["asientos_contables"]["Insert"]>;
        Relationships: [];
      };
      asiento_lineas: {
        Row: {
          id: number;
          tenant: string;
          asiento_id: number;
          cuenta_id: number;
          tercero: string | null;
          descripcion: string | null;
          debe: number;
          haber: number;
        };
        Insert: {
          id?: number;
          tenant?: string;
          asiento_id: number;
          cuenta_id: number;
          tercero?: string | null;
          descripcion?: string | null;
          debe?: number;
          haber?: number;
        };
        Update: Partial<Database["public"]["Tables"]["asiento_lineas"]["Insert"]>;
        Relationships: [];
      };
      aliados_b2b: {
        Row: {
          id: number;
          numero_contrato: string;
          aliado: string | null;
          nit: string | null;
          tipo_aliado: string | null;
          contacto: string | null;
          precio_venta: number;
          base_comision: number | null;
          // Migración 205: NULL = fila anterior (base 0/NULL cae al PVP); true = base_comision manda.
          base_explicita: boolean | null;
          // Migración 205: comisión base escrita en pesos ("Ingresar por valor"); manda sobre base × %.
          comision_valor: number | null;
          // Migración 205: la agencia ya la descontó del precio (reservar en modo neta).
          descontada_en_precio: boolean;
          pct_comision: number;
          recobro_total: number;
          pct_recobro_aliado: number;
          aplica_retencion: boolean;
          pct_retencion: number;
          estado: string;
          fecha_pago: string | null;
          created_at: string;
          tenant: string;
          aliado_id: number | null;
          // Migración 355: comisión B2B de Programas — programa de origen y los
          // % congelados al confirmar (auditoría, no se usan para recalcular).
          programa_id: number | null;
          programa_pct_proveedor: number | null;
          programa_pct_participacion: number | null;
          /** Migración 369 (#461): componentes de la comisión (programa y participación en los servicios adicionales, con bases distintas); `comision_valor` es el TOTAL. */
          comision_programa: number | null;
          base_servicios: number | null;
          pct_participacion_servicios: number | null;
          comision_servicios: number | null;
          /** Migración 374 (#461, ronda 16b): base comisionable congelada por clase de pasajero y noches adicionales; NULL = histórica. */
          evidencia_clases: Json | null;
          /** Migración 375 (#461, corrección Codex dic-2026): parte de `comision_servicios` atribuible SOLO al infante (su propia ganancia de servicios); NULL = sin infantes o histórica. */
          comision_servicios_infante: number | null;
        };
        Insert: {
          id?: number;
          numero_contrato: string;
          aliado?: string | null;
          nit?: string | null;
          tipo_aliado?: string | null;
          contacto?: string | null;
          precio_venta?: number;
          base_comision?: number | null;
          base_explicita?: boolean | null;
          comision_valor?: number | null;
          descontada_en_precio?: boolean;
          pct_comision?: number;
          recobro_total?: number;
          pct_recobro_aliado?: number;
          aplica_retencion?: boolean;
          pct_retencion?: number;
          estado?: string;
          fecha_pago?: string | null;
          created_at?: string;
          tenant?: string;
          aliado_id?: number | null;
          programa_id?: number | null;
          programa_pct_proveedor?: number | null;
          programa_pct_participacion?: number | null;
          comision_programa?: number | null;
          base_servicios?: number | null;
          pct_participacion_servicios?: number | null;
          comision_servicios?: number | null;
          evidencia_clases?: Json | null;
          comision_servicios_infante?: number | null;
        };
        Update: Partial<Database["public"]["Tables"]["aliados_b2b"]["Insert"]>;
        Relationships: [];
      };
      comision_b2b_pagos: {
        Row: {
          id: number;
          aliado_b2b_id: number;
          fecha: string;
          valor: number;
          tenant: string;
          created_at: string;
        };
        Insert: {
          id?: number;
          aliado_b2b_id: number;
          fecha?: string;
          valor: number;
          tenant?: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["comision_b2b_pagos"]["Insert"]>;
        Relationships: [];
      };
      comision_b2b_revision: {
        Row: {
          aliado_b2b_id: number;
          tenant: string;
          ficha_confirmada: number | null;
          motivo: string;
          abierta_en: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      liquidacion_comisiones: {
        Row: {
          id: number;
          numero_contrato: string;
          asesor: string | null;
          mes_liquidacion: string | null;
          precio_venta: number;
          costo_total: number;
          com_b2b_pagada: number;
          fecha_liquidacion: string | null;
          fecha_pago: string | null;
          estado: string;
          created_at: string;
        };
        Insert: {
          id?: number;
          numero_contrato: string;
          asesor?: string | null;
          mes_liquidacion?: string | null;
          precio_venta?: number;
          costo_total?: number;
          com_b2b_pagada?: number;
          fecha_liquidacion?: string | null;
          fecha_pago?: string | null;
          estado?: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["liquidacion_comisiones"]["Insert"]>;
        Relationships: [];
      };
      factura_items: {
        Row: {
          id: number;
          factura_id: number;
          descripcion: string | null;
          valor: number;
          gravable: boolean;
          orden: number;
          created_at: string;
        };
        Insert: {
          id?: number;
          factura_id: number;
          descripcion?: string | null;
          valor?: number;
          gravable?: boolean;
          orden?: number;
          created_at?: string;
        };
        Update: {
          id?: number;
          factura_id?: number;
          descripcion?: string | null;
          valor?: number;
          gravable?: boolean;
          orden?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      facturacion: {
        Row: {
          id: number;
          numero_contrato: string;
          numero_factura: string | null;
          fecha_factura: string | null;
          cliente: string | null;
          nit_cliente: string | null;
          descripcion: string | null;
          tipo_documento: string | null;
          naturaleza_ingreso: string | null;
          base_gravable: number;
          base_no_gravable: number;
          iva_descontable: number;
          base_tercero: number;
          comision_fee: number;
          factura_todo: number;
          estado_dian: string | null;
          obs_tributaria: string | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          numero_contrato: string;
          numero_factura?: string | null;
          fecha_factura?: string | null;
          cliente?: string | null;
          nit_cliente?: string | null;
          descripcion?: string | null;
          tipo_documento?: string | null;
          naturaleza_ingreso?: string | null;
          base_gravable?: number;
          base_no_gravable?: number;
          iva_descontable?: number;
          base_tercero?: number;
          comision_fee?: number;
          factura_todo?: number;
          estado_dian?: string | null;
          obs_tributaria?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["facturacion"]["Insert"]>;
        Relationships: [];
      };
      rentabilidad: {
        Row: {
          id: number;
          numero_contrato: string;
          asesor: string | null;
          destino: string | null;
          canal: string | null;
          pax: number;
          precio_venta: number;
          costo_directo: number;
          iva_generado: number;
          iva_descontable: number;
          com_b2b: number;
          com_asesor: number;
          util_bruta: number;
          prov_ica: number;
          prov_bomberil: number;
          prov_fontur: number;
          prov_renta: number;
          total_provisiones: number;
          util_neta: number;
          margen_neto: number;
          clasificacion: string | null;
          mes: string | null;
          fecha_calculo: string | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          numero_contrato: string;
          asesor?: string | null;
          destino?: string | null;
          canal?: string | null;
          pax?: number;
          precio_venta?: number;
          costo_directo?: number;
          iva_generado?: number;
          iva_descontable?: number;
          com_b2b?: number;
          com_asesor?: number;
          util_bruta?: number;
          prov_ica?: number;
          prov_bomberil?: number;
          prov_fontur?: number;
          prov_renta?: number;
          total_provisiones?: number;
          util_neta?: number;
          margen_neto?: number;
          clasificacion?: string | null;
          mes?: string | null;
          fecha_calculo?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["rentabilidad"]["Insert"]>;
        Relationships: [];
      };
      bloqueos_vuelo: {
        Row: {
          id: number;
          record: string;
          aerolinea: string | null;
          ruta: string | null;
          origen: string | null;
          tarifa_neta: number | null;
          vuelo_ida: string | null;
          fecha_ida: string | null;
          hora_salida_ida: string | null;
          hora_llegada_ida: string | null;
          vuelo_regreso: string | null;
          fecha_regreso: string | null;
          hora_salida_reg: string | null;
          hora_llegada_reg: string | null;
          cupos_total: number;
          tarifa_para_empaquetar: number;
          fecha_devolucion: string | null;
          fecha_emision: string | null;
          notas: string | null;
          proveedor_id: number | null;
          destino_id: number | null;
          rangos_edad: number[] | null;
          modalidad_emision: string | null;
          estado_emision: string | null;
          estado_pago: string | null;
          // Migración 226: fee de infante del vuelo (0 a 1,99 años). Precio = costo.
          fee_infante: number;
          // Migración 231: moneda de tarifa_neta/tarifa_para_empaquetar/fee_infante. NULL = sin acreditar. La constancia la escribe el trigger.
          moneda: "COP" | "USD" | null;
          moneda_acreditada_en: string | null;
          moneda_acreditada_por: string | null;
          moneda_acreditada_ref: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: number;
          record: string;
          proveedor_id?: number | null;
          destino_id?: number | null;
          fee_infante?: number;
          moneda?: "COP" | "USD" | null;
          rangos_edad?: number[] | null;
          aerolinea?: string | null;
          ruta?: string | null;
          origen?: string | null;
          tarifa_neta?: number | null;
          vuelo_ida?: string | null;
          fecha_ida?: string | null;
          hora_salida_ida?: string | null;
          hora_llegada_ida?: string | null;
          vuelo_regreso?: string | null;
          fecha_regreso?: string | null;
          hora_salida_reg?: string | null;
          hora_llegada_reg?: string | null;
          cupos_total?: number;
          tarifa_para_empaquetar?: number;
          fecha_devolucion?: string | null;
          fecha_emision?: string | null;
          notas?: string | null;
          modalidad_emision?: string | null;
          estado_emision?: string | null;
          estado_pago?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["bloqueos_vuelo"]["Insert"]>;
        Relationships: [];
      };
      empaquetados: {
        Row: {
          id: number;
          record: string | null;
          aerolinea: string | null;
          proveedor_id: number | null;
          destino_id: number | null;
          ruta: string | null;
          origen: string | null;
          vuelo_ida: string | null;
          fecha_ida: string;
          hora_salida_ida: string | null;
          hora_llegada_ida: string | null;
          vuelo_regreso: string | null;
          fecha_regreso: string | null;
          hora_salida_reg: string | null;
          hora_llegada_reg: string | null;
          tarifa_proveedor: number;
          tarifa_para_empaquetar: number;
          fee_infante: number;
          compra_inicio: string | null;
          compra_fin: string | null;
          estado_emision: string | null;
          estado_pago: string | null;
          notas: string | null;
          activo: boolean;
          created_at: string;
          updated_at: string;
          // La migración 227 (#63) agrega `moneda` (COP o USD desde la 230). NO se tipa aquí a propósito: la vista
          // `empaquetados_basica` (224) refleja este Row menos los costos y la prueba de deriva la protege; el código
          // la lee con consultas sin tipo (lib/reservar/prepararOferta63.ts) y no la necesita en la vista.
        };
        Insert: {
          id?: number;
          record?: string | null;
          aerolinea?: string | null;
          proveedor_id?: number | null;
          destino_id?: number | null;
          ruta?: string | null;
          origen?: string | null;
          vuelo_ida?: string | null;
          fecha_ida: string;
          hora_salida_ida?: string | null;
          hora_llegada_ida?: string | null;
          vuelo_regreso?: string | null;
          fecha_regreso?: string | null;
          hora_salida_reg?: string | null;
          hora_llegada_reg?: string | null;
          tarifa_proveedor?: number;
          tarifa_para_empaquetar?: number;
          fee_infante?: number;
          compra_inicio?: string | null;
          compra_fin?: string | null;
          estado_emision?: string | null;
          estado_pago?: string | null;
          notas?: string | null;
          activo?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["empaquetados"]["Insert"]>;
        Relationships: [];
      };
      armado_empaquetados: {
        Row: { paquete_id: number; empaquetado_id: number; aplica_mk: boolean; ta: number };
        Insert: { paquete_id: number; empaquetado_id: number; aplica_mk?: boolean; ta?: number };
        Update: Partial<Database["public"]["Tables"]["armado_empaquetados"]["Insert"]>;
        Relationships: [];
      };
      empaquetado_cambios: {
        Row: { id: number; empaquetado_id: number; detalle: string | null; nota: string | null; registrado_por: string | null; created_at: string };
        Insert: { id?: number; empaquetado_id: number; detalle?: string | null; nota?: string | null; registrado_por?: string | null; created_at?: string };
        Update: Partial<Database["public"]["Tables"]["empaquetado_cambios"]["Insert"]>;
        Relationships: [];
      };
      sillas: {
        Row: {
          id: number;
          bloqueo_id: number;
          numero_silla: number | null;
          estado: Database["public"]["Enums"]["estado_silla"];
          numero_contrato: string | null;
          pasajero_nombres: string | null;
          pasajero_apellidos: string | null;
          tipo_doc: string | null;
          numero_doc: string | null;
          nacimiento: string | null;
          asesor: string | null;
          agencia: string | null;
          hotel: string | null;
          acomodacion: string | null;
          plazo: string | null;
          inf_nombres: string | null;
          inf_apellidos: string | null;
          inf_tipo_doc: string | null;
          inf_numero: string | null;
          inf_nacimiento: string | null;
          responsable_menor: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: number;
          bloqueo_id: number;
          numero_silla?: number | null;
          estado?: Database["public"]["Enums"]["estado_silla"];
          numero_contrato?: string | null;
          pasajero_nombres?: string | null;
          pasajero_apellidos?: string | null;
          tipo_doc?: string | null;
          numero_doc?: string | null;
          nacimiento?: string | null;
          asesor?: string | null;
          agencia?: string | null;
          hotel?: string | null;
          acomodacion?: string | null;
          plazo?: string | null;
          inf_nombres?: string | null;
          inf_apellidos?: string | null;
          inf_tipo_doc?: string | null;
          inf_numero?: string | null;
          inf_nacimiento?: string | null;
          responsable_menor?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["sillas"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "sillas_bloqueo_id_fkey";
            columns: ["bloqueo_id"];
            referencedRelation: "bloqueos_vuelo";
            referencedColumns: ["id"];
          },
          // #75: permite traer el uid del contrato embebido en la consulta de las sillas (ventas(contrato_uid)).
          {
            foreignKeyName: "sillas_numero_contrato_fkey";
            columns: ["numero_contrato"];
            referencedRelation: "ventas";
            referencedColumns: ["numero_contrato"];
          }
        ];
      };
      bloqueo_cambios: {
        Row: {
          id: number;
          bloqueo_id: number;
          fecha: string;
          detalle: string | null;
          nota: string | null;
          registrado_por: string | null;
        };
        Insert: {
          id?: number;
          bloqueo_id: number;
          fecha?: string;
          detalle?: string | null;
          nota?: string | null;
          registrado_por?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["bloqueo_cambios"]["Insert"]>;
        Relationships: [];
      };
      movimientos_silla: {
        Row: {
          id: number;
          silla_id: number;
          bloqueo_origen_id: number | null;
          bloqueo_destino_id: number | null;
          motivo: string | null;
          fecha_movimiento: string;
          registrado_por: string | null;
          // Migración 194: el historial distingue el tipo y guarda la foto del movimiento.
          tipo: "legado" | "traslado_cupo" | "mover_datos" | "mover_con_cupo" | "retiro_cupo";
          operacion_id: string | null;
          silla_destino_id: number | null;
          numero_silla_origen: number | null;
          numero_silla_destino: number | null;
          numero_contrato: string | null;
          contrato_manual: string | null;
          contrato_manual_clase: string | null;
          contrato_manual_resuelto: string | null;
          estado_silla: string | null;
          cupos_origen_antes: number | null;
          cupos_origen_despues: number | null;
          cupos_destino_antes: number | null;
          cupos_destino_despues: number | null;
          registrado_por_id: string | null;
        };
        Insert: {
          id?: number;
          silla_id: number;
          bloqueo_origen_id?: number | null;
          bloqueo_destino_id?: number | null;
          motivo?: string | null;
          fecha_movimiento?: string;
          registrado_por?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["movimientos_silla"]["Insert"]>;
        Relationships: [];
      };
      destinos: {
        Row: {
          id: number;
          nombre: string;
          codigo_iata: string | null;
          pais: string | null;
          activo: boolean;
        };
        Insert: {
          id?: number;
          nombre: string;
          codigo_iata?: string | null;
          pais?: string | null;
          activo?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["destinos"]["Insert"]>;
        Relationships: [];
      };
      aerolineas: {
        Row: {
          id: number;
          nombre: string;
          activo: boolean;
          created_at: string;
        };
        Insert: {
          id?: number;
          nombre: string;
          activo?: boolean;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["aerolineas"]["Insert"]>;
        Relationships: [];
      };
      aerolinea_tarifas: {
        Row: {
          id: number;
          aerolinea_id: number;
          nombre: string;
          descripcion: string;
          orden: number;
          created_at: string;
        };
        Insert: {
          id?: number;
          aerolinea_id: number;
          nombre: string;
          descripcion: string;
          orden?: number;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["aerolinea_tarifas"]["Insert"]>;
        Relationships: [];
      };
      hoteles: {
        Row: {
          id: number;
          destino_id: number;
          nombre: string;
          zona: string | null;
          notas: string | null;
          activo: boolean;
          proveedor_id: number | null;
          edad_infante_min: number | null;
          edad_infante_max: number | null;
          edad_nino_min: number | null;
          edad_nino_max: number | null;
          rangos_edad: number[] | null;
          pax_min: number | null;
          pax_max: number | null;
          contacto_telefono: string | null;
          email_comercial: string | null;
          estrellas: number | null;
          clasificacion: string | null;
          descripcion: string | null;
          ubicacion: string | null;
          video_url: string | null;
          moneda: string;
          infante_cargo_neto: number;
          infante_cargo_desc: string | null;
          infante_nota: string | null;
          nino_nota: string | null;
          adults_only: boolean;
          pet_friendly: boolean;
          pet_costo_neto: number;
          pet_costo_desc: string | null;
          pet_nota: string | null;
          modelo_tarifario: "persona" | "unidad";
          // Migración 270 (#120): se ofrece sin tarifa publicada («Tarifa y disponibilidad bajo solicitud»). Marca humana, apagada por defecto.
          tarifa_bajo_solicitud: boolean;
        };
        Insert: {
          id?: number;
          destino_id: number;
          nombre: string;
          zona?: string | null;
          notas?: string | null;
          activo?: boolean;
          proveedor_id?: number | null;
          edad_infante_min?: number | null;
          edad_infante_max?: number | null;
          edad_nino_min?: number | null;
          edad_nino_max?: number | null;
          rangos_edad?: number[] | null;
          pax_min?: number | null;
          pax_max?: number | null;
          contacto_telefono?: string | null;
          email_comercial?: string | null;
          estrellas?: number | null;
          clasificacion?: string | null;
          moneda?: string;
          descripcion?: string | null;
          ubicacion?: string | null;
          video_url?: string | null;
          infante_cargo_neto?: number;
          infante_cargo_desc?: string | null;
          infante_nota?: string | null;
          nino_nota?: string | null;
          adults_only?: boolean;
          tarifa_bajo_solicitud?: boolean;
          pet_friendly?: boolean;
          pet_costo_neto?: number;
          pet_costo_desc?: string | null;
          pet_nota?: string | null;
          modelo_tarifario?: "persona" | "unidad";
        };
        Update: Partial<Database["public"]["Tables"]["hoteles"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "hoteles_destino_id_fkey";
            columns: ["destino_id"];
            referencedRelation: "destinos";
            referencedColumns: ["id"];
          }
        ];
      };
      habitaciones: {
        Row: { id: number; hotel_id: number; nombre: string };
        Insert: { id?: number; hotel_id: number; nombre: string };
        Update: Partial<Database["public"]["Tables"]["habitaciones"]["Insert"]>;
        Relationships: [];
      };
      planes_alimentacion: {
        Row: {
          id: number;
          codigo: string;
          nombre: string;
          descripcion: string | null;
          nota_especial: string | null;
          activo: boolean;
        };
        Insert: {
          id?: number;
          codigo: string;
          nombre: string;
          descripcion?: string | null;
          nota_especial?: string | null;
          activo?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["planes_alimentacion"]["Insert"]>;
        Relationships: [];
      };
      temporadas: {
        Row: {
          id: number;
          destino_id: number;
          nombre: Database["public"]["Enums"]["temporada_tipo"];
          anio: number;
        };
        Insert: {
          id?: number;
          destino_id: number;
          nombre: Database["public"]["Enums"]["temporada_tipo"];
          anio?: number;
        };
        Update: Partial<Database["public"]["Tables"]["temporadas"]["Insert"]>;
        Relationships: [];
      };
      temporada_fechas: {
        Row: {
          id: number;
          temporada_id: number;
          fecha_inicio: string;
          fecha_fin: string;
        };
        Insert: {
          id?: number;
          temporada_id: number;
          fecha_inicio: string;
          fecha_fin: string;
        };
        Update: Partial<Database["public"]["Tables"]["temporada_fechas"]["Insert"]>;
        Relationships: [];
      };
      tarifas: {
        Row: {
          id: number;
          hotel_id: number;
          habitacion_id: number | null;
          plan_id: number;
          temporada_id: number;
          noches: number;
          comisionable: boolean;
          impuesto_no_comisionable: number;
          notas: string | null;
          activo: boolean;
          costo_base: number | null;
          pct_mk: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: number;
          hotel_id: number;
          habitacion_id?: number | null;
          plan_id: number;
          temporada_id: number;
          noches?: number;
          comisionable?: boolean;
          impuesto_no_comisionable?: number;
          notas?: string | null;
          activo?: boolean;
          costo_base?: number | null;
          pct_mk?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["tarifas"]["Insert"]>;
        Relationships: [];
      };
      tarifa_precios: {
        Row: {
          id: number;
          tarifa_id: number;
          acomodacion: Database["public"]["Enums"]["acomodacion_tipo"];
          precio: number;
        };
        Insert: {
          id?: number;
          tarifa_id: number;
          acomodacion: Database["public"]["Enums"]["acomodacion_tipo"];
          precio: number;
        };
        Update: Partial<Database["public"]["Tables"]["tarifa_precios"]["Insert"]>;
        Relationships: [];
      };
      itinerarios: {
        Row: {
          id: number;
          destino_id: number;
          bloqueo_id: number | null;
          ruta: string | null;
          fecha_ida: string | null;
          fecha_regreso: string | null;
          cupos: number;
          activo: boolean;
        };
        Insert: {
          id?: number;
          destino_id: number;
          bloqueo_id?: number | null;
          ruta?: string | null;
          fecha_ida?: string | null;
          fecha_regreso?: string | null;
          cupos?: number;
          activo?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["itinerarios"]["Insert"]>;
        Relationships: [];
      };
      inclusiones: {
        Row: {
          id: number;
          destino_id: number;
          tipo: string;
          texto: string;
          orden: number;
        };
        Insert: {
          id?: number;
          destino_id: number;
          tipo: string;
          texto: string;
          orden?: number;
        };
        Update: Partial<Database["public"]["Tables"]["inclusiones"]["Insert"]>;
        Relationships: [];
      };
      contrato_pasajeros: {
        Row: {
          id: number;
          numero_contrato: string;
          nombre: string;
          // Migración 187 — solo para pasajeros creados desde la 187 en
          // adelante (UPDATE best-effort posterior a la creación, mismo split
          // que ya capturaba el formulario). Null en filas históricas.
          nombres: string | null;
          apellidos: string | null;
          tipo_id: string | null;
          identificacion: string | null;
          fecha_nacimiento: string | null;
          nacionalidad: string | null;
          es_infante: boolean;
          orden: number;
          responsable_id: number | null;
        };
        Insert: {
          id?: number;
          numero_contrato: string;
          nombre: string;
          nombres?: string | null;
          apellidos?: string | null;
          tipo_id?: string | null;
          identificacion?: string | null;
          fecha_nacimiento?: string | null;
          nacionalidad?: string | null;
          es_infante?: boolean;
          orden?: number;
          responsable_id?: number | null;
        };
        Update: Partial<Database["public"]["Tables"]["contrato_pasajeros"]["Insert"]>;
        Relationships: [];
      };
      contrato_hoteles: {
        Row: {
          id: number;
          numero_contrato: string;
          nombre: string;
          ciudad: string | null;
          alimentacion: string | null;
          acomodacion: string | null;
          detalle_acomodacion: string | null;
          fecha_ingreso: string | null;
          fecha_salida: string | null;
          categoria: string | null;
          proveedor: string | null;
          orden: number;
          // Migración 178 (PROPUESTA, no aplicada) — condiciones de tarifa/
          // promoción Dubai REALMENTE aplicadas (texto libre de
          // `tarifa_hotel.notas`), copiadas UNA VEZ al convertir desde el
          // snapshot de la cotización (nunca releídas de `tarifa_hotel`).
          // NULL = sin snapshot que copiar (contrato histórico, o el ítem
          // nunca trajo `ref`) — nunca se confunde con "cero condiciones"
          // (eso se guarda como `[]`). Ver lib/calc/condicionesTarifa.ts.
          condiciones_tarifa: Json | null;
        };
        Insert: {
          id?: number;
          numero_contrato: string;
          nombre: string;
          ciudad?: string | null;
          alimentacion?: string | null;
          acomodacion?: string | null;
          detalle_acomodacion?: string | null;
          fecha_ingreso?: string | null;
          fecha_salida?: string | null;
          categoria?: string | null;
          proveedor?: string | null;
          orden?: number;
          condiciones_tarifa?: Json | null;
        };
        Update: Partial<Database["public"]["Tables"]["contrato_hoteles"]["Insert"]>;
        Relationships: [];
      };
      contrato_vuelos: {
        Row: {
          id: number;
          numero_contrato: string;
          aerolinea: string | null;
          origen_codigo: string | null;
          origen_ciudad: string | null;
          destino_codigo: string | null;
          destino_ciudad: string | null;
          servicios: string | null;
          fecha_salida: string | null;
          record: string | null;
          vuelo_ida: string | null;
          vuelo_regreso: string | null;
          hora_salida_ida: string | null;
          hora_llegada_ida: string | null;
          hora_salida_reg: string | null;
          hora_llegada_reg: string | null;
          fecha_regreso: string | null;
          numero_vuelo: string | null;
          hora_salida: string | null;
          hora_llegada: string | null;
          direccion: string | null;
          orden: number;
        };
        Insert: {
          id?: number;
          numero_contrato: string;
          aerolinea?: string | null;
          origen_codigo?: string | null;
          origen_ciudad?: string | null;
          destino_codigo?: string | null;
          destino_ciudad?: string | null;
          servicios?: string | null;
          fecha_salida?: string | null;
          record?: string | null;
          vuelo_ida?: string | null;
          vuelo_regreso?: string | null;
          hora_salida_ida?: string | null;
          hora_llegada_ida?: string | null;
          hora_salida_reg?: string | null;
          hora_llegada_reg?: string | null;
          fecha_regreso?: string | null;
          numero_vuelo?: string | null;
          hora_salida?: string | null;
          hora_llegada?: string | null;
          direccion?: string | null;
          orden?: number;
        };
        Update: Partial<Database["public"]["Tables"]["contrato_vuelos"]["Insert"]>;
        Relationships: [];
      };
      // Migración 157: estado de emisión de UN contrato completo (no por
      // tramo) — editor operativo de vuelos, módulo Vuelos.
      contrato_vuelo_control: {
        Row: { numero_contrato: string; estado_emision: string | null; created_at: string; updated_at: string };
        Insert: { numero_contrato: string; estado_emision?: string | null; created_at?: string; updated_at?: string };
        Update: Partial<Database["public"]["Tables"]["contrato_vuelo_control"]["Insert"]>;
        Relationships: [];
      };
      contrato_vuelo_control_cambios: {
        Row: { id: number; numero_contrato: string; detalle: string | null; nota: string | null; registrado_por: string | null; created_at: string };
        Insert: { id?: number; numero_contrato: string; detalle?: string | null; nota?: string | null; registrado_por?: string | null; created_at?: string };
        Update: Partial<Database["public"]["Tables"]["contrato_vuelo_control_cambios"]["Insert"]>;
        Relationships: [];
      };
      contrato_servicios: {
        // 262/264 (provisionales, sin aplicar): alcance vendido de un traslado y servicio del catálogo de la línea.
        Row: { id: number; numero_contrato: string; tipo: string; descripcion: string; proveedor: string | null; costo: number | null; orden: number | null; alcance_traslado?: "llegada" | "salida" | "ida_regreso" | null; servicio_id?: number | null; clave_enlace?: string | null };
        Insert: { id?: number; numero_contrato: string; tipo?: string; descripcion: string; proveedor?: string | null; costo?: number | null; orden?: number | null; alcance_traslado?: "llegada" | "salida" | "ida_regreso" | null; servicio_id?: number | null; clave_enlace?: string | null };
        Update: Partial<Database["public"]["Tables"]["contrato_servicios"]["Insert"]>;
        Relationships: [];
      };
      contrato_items: {
        // Migración 176 (Fase 3F-2): `modo_precio`/`valor_total` — sin
        // cambios de comportamiento para ninguna fila existente ni para
        // ningún insert de aplicación todavía (ver la migración). "total"
        // (Bernalo) no tiene ningún escritor real hasta 3F-3.
        Row: {
          id: number;
          numero_contrato: string;
          descripcion: string;
          adultos: number;
          ninos: number;
          tarifa_adulto: number;
          tarifa_nino: number;
          orden: number;
          modo_precio: string;
          valor_total: number | null;
        };
        Insert: {
          id?: number;
          numero_contrato: string;
          descripcion: string;
          adultos?: number;
          ninos?: number;
          tarifa_adulto?: number;
          tarifa_nino?: number;
          orden?: number;
          modo_precio?: string;
          valor_total?: number | null;
        };
        Update: Partial<Database["public"]["Tables"]["contrato_items"]["Insert"]>;
        Relationships: [];
      };
      // #94 (migración 304): resumen de precios del cliente congelado al convertir la cotización. Solo importes de cara al cliente; escribe el servidor (service_role).
      contrato_resumen_precios: {
        Row: { numero_contrato: string; resumen: Json; created_at: string };
        Insert: { numero_contrato: string; resumen: Json; created_at?: string };
        Update: Partial<Database["public"]["Tables"]["contrato_resumen_precios"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "contrato_resumen_precios_numero_contrato_fkey";
            columns: ["numero_contrato"];
            isOneToOne: true;
            referencedRelation: "ventas";
            referencedColumns: ["numero_contrato"];
          },
        ];
      };
      // Migración 176 (Fase 3F-2): snapshot PRIVADO por habitación física de
      // un contrato Bernalo (neto/bruto/comisión/fuente en `snapshot`, un
      // `SnapshotAlojamiento` completo de `lib/calc/unidadAlojamiento.ts`).
      // RLS activa SIN NINGUNA policy en esta fase — solo `service_role`
      // (que bypassa RLS) puede tocar esta tabla; sin frontera server-side
      // todavía (3F-3). `Json` para `snapshot`/`edades_menores` porque la
      // forma exacta la garantiza el motor TypeScript, no la base.
      contrato_alojamiento_bernalo: {
        Row: {
          id: number;
          numero_contrato: string;
          habitacion_id: string;
          orden: number;
          hotel_id: number | null;
          hotel_nombre: string;
          categoria: string | null;
          alimentacion: string | null;
          adultos: number;
          edades_menores: Json;
          snapshot: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: number;
          numero_contrato: string;
          habitacion_id: string;
          orden?: number;
          hotel_id?: number | null;
          hotel_nombre: string;
          categoria?: string | null;
          alimentacion?: string | null;
          adultos: number;
          edades_menores?: Json;
          snapshot: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["contrato_alojamiento_bernalo"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "contrato_alojamiento_bernalo_numero_contrato_fkey";
            columns: ["numero_contrato"];
            isOneToOne: false;
            referencedRelation: "ventas";
            referencedColumns: ["numero_contrato"];
          },
          {
            foreignKeyName: "contrato_alojamiento_bernalo_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hoteles";
            referencedColumns: ["id"];
          },
        ];
      };
      paquetes: {
        Row: {
          id: number;
          categoria: Database["public"]["Enums"]["paquete_categoria"];
          destino_id: number | null;
          nombre: string;
          descripcion: string | null;
          plan_alimentacion: string | null;
          noches: number;
          comisionable: boolean;
          impuesto_no_comisionable: number;
          bloqueo_id: number | null;
          activo: boolean;
          notas: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: number;
          categoria: Database["public"]["Enums"]["paquete_categoria"];
          destino_id?: number | null;
          nombre: string;
          descripcion?: string | null;
          plan_alimentacion?: string | null;
          noches?: number;
          comisionable?: boolean;
          impuesto_no_comisionable?: number;
          bloqueo_id?: number | null;
          activo?: boolean;
          notas?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["paquetes"]["Insert"]>;
        Relationships: [];
      };
      paquete_hoteles: {
        Row: {
          id: number;
          paquete_id: number;
          nombre: string;
          ciudad: string | null;
          alimentacion: string | null;
          acomodacion_detalle: string | null;
          noches: number;
          orden: number;
        };
        Insert: {
          id?: number;
          paquete_id: number;
          nombre: string;
          ciudad?: string | null;
          alimentacion?: string | null;
          acomodacion_detalle?: string | null;
          noches?: number;
          orden?: number;
        };
        Update: Partial<Database["public"]["Tables"]["paquete_hoteles"]["Insert"]>;
        Relationships: [];
      };
      paquete_precios: {
        Row: {
          id: number;
          paquete_id: number;
          acomodacion: Database["public"]["Enums"]["acomodacion_tipo"];
          precio: number;
        };
        Insert: {
          id?: number;
          paquete_id: number;
          acomodacion: Database["public"]["Enums"]["acomodacion_tipo"];
          precio: number;
        };
        Update: Partial<Database["public"]["Tables"]["paquete_precios"]["Insert"]>;
        Relationships: [];
      };
      paquete_costos: {
        Row: {
          paquete_id: number;
          costo_hotel: number;
          costo_aereo: number;
          costo_receptivo: number;
          costo_asistencia: number;
          otros_costos: number;
        };
        Insert: {
          paquete_id: number;
          costo_hotel?: number;
          costo_aereo?: number;
          costo_receptivo?: number;
          costo_asistencia?: number;
          otros_costos?: number;
        };
        Update: Partial<Database["public"]["Tables"]["paquete_costos"]["Insert"]>;
        Relationships: [];
      };
      categorias_habitacion: {
        Row: { id: number; nombre: string; descripcion: string | null; activo: boolean; created_at: string };
        Insert: { id?: number; nombre: string; descripcion?: string | null; activo?: boolean; created_at?: string };
        Update: Partial<Database["public"]["Tables"]["categorias_habitacion"]["Insert"]>;
        Relationships: [];
      };
      hotel_categorias: {
        // descripcion/incluye = migración 303 (#45): texto de la categoría en ESTE hotel.
        Row: { hotel_id: number; categoria_id: number; descripcion: string | null; incluye: string | null };
        Insert: { hotel_id: number; categoria_id: number; descripcion?: string | null; incluye?: string | null };
        Update: Partial<Database["public"]["Tables"]["hotel_categorias"]["Insert"]>;
        Relationships: [];
      };
      hotel_regimenes: {
        Row: { hotel_id: number; plan_id: number };
        Insert: { hotel_id: number; plan_id: number };
        Update: Partial<Database["public"]["Tables"]["hotel_regimenes"]["Insert"]>;
        Relationships: [];
      };
      hotel_temporadas: {
        // condicion_pago_* = migración 164. hotel_temporadas NO tiene columna de
        // restricción comercial: se deriva 100% implícita (ver lib/cotizacion/condicionPagoCatalogo.ts).
        Row: { id: number; hotel_id: number; nombre: string; fecha_inicio: string | null; fecha_fin: string | null; orden: number; prioridad: number; compra_inicio: string | null; compra_fin: string | null; tipo: string; descuento_valor: number | null; rangos: Json; blackouts: Json; min_noches: number; regimen_restringido: string | null; condicion_pago_tipo: string; condicion_pago_pct_inicial: number | null; condicion_pago_dias_saldo: number | null;
          // Migración 300 (#43/#60 entrega 4, PROPUESTA — no aplicada). NULL = promoción existente sin cambios.
          promo_base_id: number | null; descuento_unidad: string | null; noche_gratis_regla: string | null; dias_promo: number[] | null;
          // Migración 310 (#125, PROPUESTA — no aplicada): seguir la base ganadora cada noche + un niño gratis por habitación.
          promo_sigue_base: boolean; nino_gratis: boolean; nino_gratis_edad_min: number | null; nino_gratis_edad_max: number | null };
        Insert: { id?: number; hotel_id: number; nombre: string; fecha_inicio?: string | null; fecha_fin?: string | null; orden?: number; prioridad?: number; compra_inicio?: string | null; compra_fin?: string | null; tipo?: string; descuento_valor?: number | null; rangos?: Json; blackouts?: Json; min_noches?: number; regimen_restringido?: string | null; condicion_pago_tipo?: string; condicion_pago_pct_inicial?: number | null; condicion_pago_dias_saldo?: number | null;
          promo_base_id?: number | null; descuento_unidad?: string | null; noche_gratis_regla?: string | null; dias_promo?: number[] | null;
          promo_sigue_base?: boolean; nino_gratis?: boolean; nino_gratis_edad_min?: number | null; nino_gratis_edad_max?: number | null };
        Update: Partial<Database["public"]["Tables"]["hotel_temporadas"]["Insert"]>;
        Relationships: [];
      };
      hotel_calculadora: {
        // version: migración 297 (PROPUESTA) — cambia en CADA escritura (trigger); los escritores condicionan por ella.
        Row: { id: number; hotel_id: number; tipo: string; params: Json; updated_at: string; version: number };
        Insert: { id?: number; hotel_id: number; tipo?: string; params?: Json; updated_at?: string };
        Update: Partial<Database["public"]["Tables"]["hotel_calculadora"]["Insert"]>;
        Relationships: [];
      };
      formas_pago: {
        Row: { id: number; nombre: string; activo: boolean; orden: number; created_at: string };
        Insert: { id?: number; nombre: string; activo?: boolean; orden?: number; created_at?: string };
        Update: Partial<Database["public"]["Tables"]["formas_pago"]["Insert"]>;
        Relationships: [];
      };
      escalas_comision: {
        Row: { id: number; nombre: string; activo: boolean; created_at: string };
        Insert: { id?: number; nombre: string; activo?: boolean; created_at?: string };
        Update: Partial<Database["public"]["Tables"]["escalas_comision"]["Insert"]>;
        Relationships: [];
      };
      escala_rangos: {
        Row: { id: number; escala_id: number; pvp_desde: number; pvp_hasta: number | null; pct: number; orden: number };
        Insert: { id?: number; escala_id: number; pvp_desde?: number; pvp_hasta?: number | null; pct?: number; orden?: number };
        Update: Partial<Database["public"]["Tables"]["escala_rangos"]["Insert"]>;
        Relationships: [];
      };
      liquidacion_descuentos: {
        Row: {
          id: number;
          usuario_id: string;
          mes: string;
          valor: number;
          descripcion: string | null;
          numero_contrato: string | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          usuario_id: string;
          mes: string;
          valor: number;
          descripcion?: string | null;
          numero_contrato?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["liquidacion_descuentos"]["Insert"]>;
        Relationships: [];
      };
      crm_contactos: {
        Row: {
          id: number; categoria: string; nombre: string; tipo_doc: string | null; documento: string | null;
          email: string | null; telefono: string | null; ciudad: string | null; pais: string | null;
          fecha_nacimiento: string | null; genero: string | null; origen: string | null; etiquetas: string[] | null;
          subcategoria: string | null;
          acepta_publicidad: boolean; no_contactar: boolean; notas: string | null; created_at: string; updated_at: string;
          // Hotfix de acceso: agencia del contacto. NULL = histórico sin
          // atribuir (solo superadmin/gerencia lo ven).
          tenant: string | null;
        };
        Insert: {
          id?: number; categoria?: string; nombre: string; tipo_doc?: string | null; documento?: string | null;
          email?: string | null; telefono?: string | null; ciudad?: string | null; pais?: string | null;
          fecha_nacimiento?: string | null; genero?: string | null; origen?: string | null; etiquetas?: string[] | null;
          subcategoria?: string | null;
          acepta_publicidad?: boolean; no_contactar?: boolean; notas?: string | null; created_at?: string; updated_at?: string;
          tenant?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["crm_contactos"]["Insert"]>;
        Relationships: [];
      };
      // Migración 202: leads manuales. Entidad PROPIA, separada de
      // `crm_contactos` a propósito: un lead no es un contacto y el MVP no
      // los convierte. `*_norm` son columnas generadas por la BD (dedupe).
      crm_leads: {
        Row: {
          id: number; tenant: string; etapa: string; canal: string; nombre: string;
          telefono: string | null; email: string | null;
          // Identidad documental = tipo + número (nunca el número solo). Ambos
          // nulos o ambos presentes; catálogo en `CRM_LEAD_TIPOS_DOC`.
          tipo_doc: string | null; documento: string | null;
          telefono_norm: string | null; email_norm: string | null; documento_norm: string | null;
          interes: string | null; origen_detalle: string | null; notas: string | null;
          responsable_id: string | null; creado_por: string | null; proxima_accion_at: string | null;
          cerrado_at: string | null; created_at: string; updated_at: string;
        };
        Insert: {
          id?: number; tenant?: string; etapa?: string; canal: string; nombre: string;
          telefono?: string | null; email?: string | null; tipo_doc?: string | null; documento?: string | null;
          interes?: string | null; origen_detalle?: string | null; notas?: string | null;
          responsable_id?: string | null; creado_por?: string | null; proxima_accion_at?: string | null;
          cerrado_at?: string | null; created_at?: string; updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["crm_leads"]["Insert"]>;
        Relationships: [];
      };
      crm_lead_actividades: {
        Row: {
          id: number; lead_id: number; tipo: string; cuerpo: string | null; proxima_accion_at: string | null;
          actor_id: string | null; actor_email: string | null; created_at: string;
        };
        Insert: {
          id?: number; lead_id: number; tipo: string; cuerpo?: string | null; proxima_accion_at?: string | null;
          actor_id?: string | null; actor_email?: string | null; created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["crm_lead_actividades"]["Insert"]>;
        Relationships: [];
      };
      crm_email_config: {
        Row: { id: number; proveedor: string; remitente_email: string | null; remitente_nombre: string | null; responder_a: string | null; api_key: string | null; firma_html: string | null; activo: boolean; updated_at: string };
        Insert: { id?: number; proveedor?: string; remitente_email?: string | null; remitente_nombre?: string | null; responder_a?: string | null; api_key?: string | null; firma_html?: string | null; activo?: boolean; updated_at?: string };
        Update: Partial<Database["public"]["Tables"]["crm_email_config"]["Insert"]>;
        Relationships: [];
      };
      crm_campanas: {
        Row: { id: number; asunto: string; cuerpo_html: string | null; categoria: string | null; tipo: string; total: number; enviados: number; fallidos: number; estado: string; created_at: string };
        Insert: { id?: number; asunto: string; cuerpo_html?: string | null; categoria?: string | null; tipo?: string; total?: number; enviados?: number; fallidos?: number; estado?: string; created_at?: string };
        Update: Partial<Database["public"]["Tables"]["crm_campanas"]["Insert"]>;
        Relationships: [];
      };
      crm_material: {
        Row: { id: number; destino: string | null; hotel_producto: string; hotel_id: number | null; tipo_material: string | null; fuente: string | null; estado: string; prioridad: string; link_archivo: string | null; fecha_material: string | null; observaciones: string | null; activo: boolean; created_at: string; updated_at: string };
        Insert: { id?: number; destino?: string | null; hotel_producto: string; hotel_id?: number | null; tipo_material?: string | null; fuente?: string | null; estado?: string; prioridad?: string; link_archivo?: string | null; fecha_material?: string | null; observaciones?: string | null; activo?: boolean; created_at?: string; updated_at?: string };
        Update: Partial<Database["public"]["Tables"]["crm_material"]["Insert"]>;
        Relationships: [];
      };
      crm_envio: {
        Row: { id: number; material_id: number | null; destino: string | null; hotel_producto: string; tipo_material: string | null; fecha_envio: string; lista_enviada: string | null; canal: string | null; objetivo: string | null; enfoque: string | null; resultado: string; responsable: string | null; observaciones: string | null; created_at: string };
        Insert: { id?: number; material_id?: number | null; destino?: string | null; hotel_producto: string; tipo_material?: string | null; fecha_envio: string; lista_enviada?: string | null; canal?: string | null; objetivo?: string | null; enfoque?: string | null; resultado?: string; responsable?: string | null; observaciones?: string | null; created_at?: string };
        Update: Partial<Database["public"]["Tables"]["crm_envio"]["Insert"]>;
        Relationships: [];
      };
      crm_difusion_plan: {
        Row: { id: number; material_id: number | null; fecha_programada: string; destino: string | null; hotel_producto: string | null; tipo_material: string | null; canal: string | null; lista_objetivo: string | null; enfoque: string | null; estado: string; observaciones: string | null; created_at: string; updated_at: string; vigencia_hasta: string | null };
        Insert: { id?: number; material_id?: number | null; fecha_programada: string; destino?: string | null; hotel_producto?: string | null; tipo_material?: string | null; canal?: string | null; lista_objetivo?: string | null; enfoque?: string | null; estado?: string; observaciones?: string | null; created_at?: string; updated_at?: string; vigencia_hasta?: string | null };
        Update: Partial<Database["public"]["Tables"]["crm_difusion_plan"]["Insert"]>;
        Relationships: [];
      };
      contrato_adjuntos: {
        Row: { id: number; numero_contrato: string; tipo: string; nombre: string | null; path: string; size_bytes: number | null; subido_por: string | null; created_at: string };
        Insert: { id?: number; numero_contrato: string; tipo?: string; nombre?: string | null; path: string; size_bytes?: number | null; subido_por?: string | null; created_at?: string };
        Update: Partial<Database["public"]["Tables"]["contrato_adjuntos"]["Insert"]>;
        Relationships: [];
      };
      hotel_documentos: {
        Row: { id: number; hotel_id: number; tipo: string; nombre: string | null; path: string; size_bytes: number | null; subido_por: string | null; created_at: string };
        Insert: { id?: number; hotel_id: number; tipo?: string; nombre?: string | null; path: string; size_bytes?: number | null; subido_por?: string | null; created_at?: string };
        Update: Partial<Database["public"]["Tables"]["hotel_documentos"]["Insert"]>;
        Relationships: [];
      };
      hotel_acomodaciones: {
        Row: {
          id: number; hotel_id: number;
          acomodacion: Database["public"]["Enums"]["acomodacion_tipo"];
          pax_tarifa: number; pax_max: number;
          adt_min: number; adt_max: number;
          chd_min: number; chd_max: number;
          inf_min: number; inf_max: number;
          created_at: string;
        };
        Insert: {
          id?: number; hotel_id: number;
          acomodacion: Database["public"]["Enums"]["acomodacion_tipo"];
          pax_tarifa?: number; pax_max?: number;
          adt_min?: number; adt_max?: number;
          chd_min?: number; chd_max?: number;
          inf_min?: number; inf_max?: number;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["hotel_acomodaciones"]["Insert"]>;
        Relationships: [];
      };
      tarifa_hotel: {
        Row: {
          id: number; hotel_id: number; tipo_habitacion: string | null; alimentacion: string | null;
          temporada: string | null; neto_sencilla: number | null; neto_doble: number | null;
          neto_triple: number | null; neto_multiple: number | null; neto_nino: number | null;
          neto_nino2: number | null; neto_infante: number | null; nota_infante: string | null;
          notas: string | null; created_at: string;
          // Edades propias por fila (migración 177, PROPUESTA — no aplicada
          // todavía en ningún entorno; ver supabase/migrations/20260601000177_*).
          // Las 4 son NULL o las 4 tienen valor (CHECK "todas o ninguna").
          // NULL = fallback histórico — ver lib/calc/reglaEdadTarifa.ts.
          edad_infante_min: number | null; edad_infante_max: number | null;
          edad_nino_min: number | null; edad_nino_max: number | null;
          // Migración 179 (PROPUESTA — no aplicada todavía en ningún entorno;
          // ver supabase/migrations/20260601000179_*). SOLO `true` en filas
          // generadas por `generarTarifasDubai` para `promos[]` — su neto ya
          // trae el descuento/suplemento/modificadores horneados, así que el
          // motor la usa DIRECTO en vez de recalcular el descuento desde su
          // temporada base. `temporada_base` es la temporada de la que se
          // derivó (solo auditoría, nunca se usa en el motor de liquidación).
          precio_final_autoritativo: boolean;
          temporada_base: string | null;
          // Migración 293 (#43/#60, PROPUESTA — no aplicada). Grupo de días de la vigencia;
          // NULL = todos los días (todo el dato actual). Hoy SIEMPRE NULL: la base rechaza
          // tarifas con grupo mientras los grupos estén inactivos. `grupo_dias` es la copia
          // de los días del grupo que fija el trigger (no se escribe desde la app).
          grupo_id: string | null;
          grupo_dias: number[] | null;
        };
        Insert: {
          id?: number; hotel_id: number; tipo_habitacion?: string | null; alimentacion?: string | null;
          temporada?: string | null; neto_sencilla?: number | null; neto_doble?: number | null;
          neto_triple?: number | null; neto_multiple?: number | null; neto_nino?: number | null;
          neto_nino2?: number | null; neto_infante?: number | null; nota_infante?: string | null;
          notas?: string | null; created_at?: string;
          edad_infante_min?: number | null; edad_infante_max?: number | null;
          edad_nino_min?: number | null; edad_nino_max?: number | null;
          precio_final_autoritativo?: boolean; temporada_base?: string | null;
          grupo_id?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["tarifa_hotel"]["Insert"]>;
        Relationships: [];
      };
      // Migración 293 (#43/#60, PROPUESTA — no aplicada). Grupos de días (1 = lunes … 7 = domingo)
      // de una vigencia. INACTIVOS: `activo` solo admite false (check en la base) hasta que el
      // motor los soporte; ningún código los lee todavía.
      // Migración 300 (#43/#60 entrega 4, PROPUESTA — no aplicada). Reglas por grupo de una promoción por noche.
      // Lectura interna (anon sin acceso); escritura por la RPC promocion_guardar_reglas (o directa, mismos roles).
      // Migración 301: acumulación y orden de una promoción frente a EBB / Long Stay. Escritura solo por RPC.
      hotel_promocion_cambio_pendiente: {
        Row: { promocion_id: number; cambios: Json; base: Json; faltan: string[]; propuesto_por: string | null; propuesto_en: string };
        Insert: { promocion_id: number; cambios: Json; base: Json; faltan?: string[]; propuesto_por?: string | null; propuesto_en?: string };
        Update: Partial<Database["public"]["Tables"]["hotel_promocion_cambio_pendiente"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "hotel_promocion_cambio_pendiente_promocion_id_fkey";
            columns: ["promocion_id"];
            isOneToOne: true;
            referencedRelation: "hotel_temporadas";
            referencedColumns: ["id"];
          },
        ];
      };
      hotel_promocion_combinacion: {
        Row: { promocion_id: number; estado: "heredada" | "configurada" | "pendiente"; alternativas: string[]; acumulable_ebb: boolean | null; acumulable_long_stay: boolean | null; orden: string[] | null; decidido_por: string | null; actualizado_en: string };
        Insert: { promocion_id: number; estado: "heredada" | "configurada" | "pendiente"; alternativas?: string[]; acumulable_ebb?: boolean | null; acumulable_long_stay?: boolean | null; orden?: string[] | null; decidido_por?: string | null; actualizado_en?: string };
        Update: Partial<Database["public"]["Tables"]["hotel_promocion_combinacion"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "hotel_promocion_combinacion_promocion_id_fkey";
            columns: ["promocion_id"];
            isOneToOne: true;
            referencedRelation: "hotel_temporadas";
            referencedColumns: ["id"];
          },
        ];
      };
      hotel_promocion_reglas: {
        Row: { id: string; promocion_id: number; grupo_id: string | null; valor: number; dias: number[] | null; creado_en: string; actualizado_en: string };
        Insert: { id?: string; promocion_id: number; grupo_id?: string | null; valor: number; dias?: number[] | null; creado_en?: string; actualizado_en?: string };
        Update: Partial<Database["public"]["Tables"]["hotel_promocion_reglas"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "hotel_promocion_reglas_promocion_id_fkey";
            columns: ["promocion_id"];
            isOneToOne: false;
            referencedRelation: "hotel_temporadas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hotel_promocion_reglas_grupo_id_fkey";
            columns: ["grupo_id"];
            isOneToOne: false;
            referencedRelation: "hotel_temporada_grupos";
            referencedColumns: ["id"];
          },
        ];
      };
      hotel_temporada_grupos: {
        Row: {
          id: string; temporada_id: number; nombre: string; dias: number[];
          activo: boolean; creado_en: string; actualizado_en: string;
        };
        Insert: {
          id?: string; temporada_id: number; nombre: string; dias: number[];
          activo?: false; creado_en?: string; actualizado_en?: string;
        };
        Update: Partial<Omit<Database["public"]["Tables"]["hotel_temporada_grupos"]["Insert"], "temporada_id">>;
        Relationships: [
          {
            foreignKeyName: "hotel_temporada_grupos_temporada_id_fkey";
            columns: ["temporada_id"];
            isOneToOne: false;
            referencedRelation: "hotel_temporadas";
            referencedColumns: ["id"];
          },
        ];
      };
      // Migración 295 (#43/#60 incremento 3, PROPUESTA — no aplicada). PROPUESTA de tarifas por grupo
      // (inactiva): el motor no la lee. Lectura para internos; escrituras solo por las RPC grupos_dias_*.
      // Migración 297 (PROPUESTA, número provisional). Bases de la calculadora por grupo de días (#43/#60 3b).
      // Lectura interna; escrituras solo por la RPC grupos_dias_guardar_calculadora. El motor no la lee.
      hotel_calculadora_grupo_bases: {
        // generales: migración 298 (null = usa los generales del hotel).
        Row: { id: number; grupo_id: string; tipo: string; bases: Json; generales: Json | null; version: number; updated_at: string; updated_by: string | null };
        Insert: Record<string, never>; // solo por RPC
        Update: Record<string, never>;
        Relationships: [
          {
            foreignKeyName: "hotel_calculadora_grupo_bases_grupo_id_fkey";
            columns: ["grupo_id"];
            isOneToOne: false;
            referencedRelation: "hotel_temporada_grupos";
            referencedColumns: ["id"];
          },
        ];
      };
      hotel_grupo_tarifa_propuesta: {
        Row: {
          id: number; grupo_id: string; tipo_habitacion: string; alimentacion: string;
          neto_sencilla: number | null; neto_doble: number | null; neto_triple: number | null; neto_multiple: number | null;
          neto_nino: number | null; neto_nino2: number | null; neto_infante: number | null;
          nota_infante: string | null; notas: string | null;
          edad_infante_min: number | null; edad_infante_max: number | null; edad_nino_min: number | null; edad_nino_max: number | null;
          origen_tarifa_id: number | null; origen_huella: string | null; confirmado_por: string | null; confirmado_en: string;
        };
        Insert: Record<string, never>; // solo por RPC
        Update: Record<string, never>;
        Relationships: [];
      };
      // Migración 203 (PROPUESTA — no aplicada todavía en ningún entorno).
      // Versiones anteriores de filas de `tarifa_hotel`, escritas SOLO por el
      // trigger `trg_tarifa_hotel_historial`. Lectura interna; el motor de
      // cotización/tarifario no la lee (nunca se publica).
      tarifa_hotel_historial: {
        Row: {
          id: number; tarifa_id: number; hotel_id: number;
          operacion: "UPDATE" | "DELETE"; motivo: string; datos: Json;
          // Foto de la vigencia AL MOMENTO del cambio (no la actual).
          vigencia: Json;
          vigencia_fuente: "actual" | "historial" | "no_encontrada" | "auditoria" | "auditoria_previa";
          autor_id: string | null; autor_email: string | null; registrado_en: string;
          auditoria_id: number | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      // Migración 203 (PROPUESTA). Versiones anteriores de `hotel_temporadas`
      // (trigger): permite saber cómo era una vigencia renombrada o eliminada.
      hotel_temporadas_historial: {
        Row: {
          id: number; temporada_id: number; hotel_id: number;
          operacion: "UPDATE" | "DELETE"; motivo: string; datos: Json;
          autor_id: string | null; autor_email: string | null; registrado_en: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      // Migración 173. Tabla SEPARADA de `tarifa_hotel` a propósito: esa modela el
      // cobro POR PERSONA con columnas fijas por acomodación y no puede expresar
      // "una pareja paga $550.000 por la unidad". Acá una fila = una tarifa, y el
      // `payload` es el `TarifaAlojamiento` completo que consume el motor puro
      // (`lib/calc/unidadAlojamiento.ts`) — se adapta con
      // `lib/calc/tarifaAlojamientoPersistida.ts`, que además comprueba que estas
      // columnas espejo (tarifa_id/version_tarifario/temporada/categoria/
      // alimentacion/fuente_*) coincidan con el payload.
      // `tarifa_id + version_tarifario` es globalmente único para que un snapshot
      // resuelva una sola fila. El calendario no se duplica: sigue en
      // `hotel_temporadas`, con sus rangos, blackouts y prioridad por hotel.
      // ALCANCE: solo tarifas REGULARES por noche (persona/pareja/habitación/
      // apartamento). NO es el tarifario Bernalo completo: día de sol, Navidad/Año
      // Nuevo, tarifa especial de una noche, paquetes de 2 noches/3 días, reglas de
      // comisión y condiciones generales son otro modelo (reemplazan el cálculo
      // nocturno) y no van en esta tabla.
      hotel_tarifas_unidad: {
        // `Json` (no un tipo del dominio) porque la columna es jsonb crudo: lo que
        // garantiza su forma es el motor al adaptarla, no la base. `estado` se deja
        // como `string` a propósito, igual que el resto del archivo: el CHECK de la
        // tabla es la restricción real y el adaptador valida el enum al leer.
        // El futuro editor debe actualizar `updated_at` explícitamente: esta fase
        // no introduce un trigger solo para mantener esa marca.
        // `comision_pct` (migración 175): espejo de `payload.comisionPct` —
        // comisión Bernalo, nullable SIN backfill (filas previas a la 175
        // quedan en null a propósito, ver la migración).
        Row: {
          id: number; hotel_id: number; tarifa_id: string; version_tarifario: string;
          temporada: string | null; categoria: string | null; alimentacion: string | null;
          estado: string;
          fuente_documento: string | null; fuente_pagina: number | null; payload: Json;
          comision_pct: number | null;
          created_at: string; updated_at: string;
        };
        Insert: {
          id?: number; hotel_id: number; tarifa_id: string; version_tarifario: string;
          temporada?: string | null; categoria?: string | null; alimentacion?: string | null;
          estado?: string;
          fuente_documento?: string | null; fuente_pagina?: number | null; payload: Json;
          comision_pct?: number | null;
          created_at?: string; updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["hotel_tarifas_unidad"]["Insert"]>;
        Relationships: [];
      };
      servicios_adicionales: {
        Row: {
          id: number; nombre: string; proveedor_id: number | null; destino_id: number | null;
          tarifa_neta: number; temporada: string | null; rangos_edad: number[] | null; tipo_tarifa: string;
          precio_persona: number | null; precio_grupo: number | null; categoria: string;
          descripcion: string | null; recargo_individual: number | null; moneda: string; foto_url: string | null;
          // Migración 226: NETO por infante (0 a 1,99 años). NULL = el infante paga como adulto (NULL ≠ $0).
          precio_infante: number | null;
          liquidacion: Database["public"]["Enums"]["liquidacion_tipo"]; alcance: string; activo: boolean; created_at: string;
        };
        Insert: {
          id?: number; nombre: string; proveedor_id?: number | null; destino_id?: number | null;
          tarifa_neta?: number; temporada?: string | null; rangos_edad?: number[] | null; tipo_tarifa?: string;
          precio_persona?: number | null; precio_grupo?: number | null; categoria?: string;
          descripcion?: string | null; recargo_individual?: number | null; moneda?: string; foto_url?: string | null;
          precio_infante?: number | null;
          liquidacion?: Database["public"]["Enums"]["liquidacion_tipo"]; alcance?: string; activo?: boolean; created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["servicios_adicionales"]["Insert"]>;
        Relationships: [];
      };
      servicio_tarifa_pax: {
        Row: { id: number; servicio_id: number; pax_desde: number; pax_hasta: number; precio: number; temporada: string; created_at: string };
        Insert: { id?: number; servicio_id: number; pax_desde?: number; pax_hasta?: number; precio?: number; temporada?: string; created_at?: string };
        Update: Partial<Database["public"]["Tables"]["servicio_tarifa_pax"]["Insert"]>;
        Relationships: [];
      };
      servicio_temporadas: {
        Row: { id: number; servicio_id: number; nombre: string; fecha_inicio: string | null; fecha_fin: string | null; prioridad: number; compra_inicio: string | null; compra_fin: string | null; precio_persona: number | null; precio_infante: number | null; recargo_individual: number | null; orden: number; created_at: string };
        Insert: { id?: number; servicio_id: number; nombre: string; fecha_inicio?: string | null; fecha_fin?: string | null; prioridad?: number; compra_inicio?: string | null; compra_fin?: string | null; precio_persona?: number | null; precio_infante?: number | null; recargo_individual?: number | null; orden?: number; created_at?: string };
        Update: Partial<Database["public"]["Tables"]["servicio_temporadas"]["Insert"]>;
        Relationships: [];
      };
      // 255: suplementos de traslado por franja horaria, colgados de una vigencia (servicio_temporadas).
      servicio_suplementos_franja: {
        Row: { id: number; servicio_temporada_id: number; hora_desde: string; hora_hasta: string; tramo: "llegada" | "salida" | "ambos"; tipo: "monto" | "porcentaje"; valor: number; cobro: "grupo" | "persona"; created_at: string; /** 262 (provisional, sin aplicar): rango de pasajeros; ausente/null = todos. */ pax_desde?: number | null; pax_hasta?: number | null };
        Insert: { id?: number; servicio_temporada_id: number; hora_desde: string; hora_hasta: string; tramo: "llegada" | "salida" | "ambos"; tipo: "monto" | "porcentaje"; valor: number; cobro: "grupo" | "persona"; created_at?: string; pax_desde?: number | null; pax_hasta?: number | null };
        Update: Partial<Database["public"]["Tables"]["servicio_suplementos_franja"]["Insert"]>;
        Relationships: [
          { foreignKeyName: "servicio_suplementos_franja_servicio_temporada_id_fkey"; columns: ["servicio_temporada_id"]; isOneToOne: false; referencedRelation: "servicio_temporadas"; referencedColumns: ["id"] },
        ];
      };
      // 262 (provisional, sin aplicar): precio PROPIO por trayecto / ida y regreso de una vigencia de servicio, con rango de pasajeros opcional.
      servicio_precio_alcance: {
        Row: { id: number; servicio_temporada_id: number; alcance: "trayecto" | "ida_regreso"; pax_desde: number | null; pax_hasta: number | null; precio: number; created_at: string };
        Insert: { id?: number; servicio_temporada_id: number; alcance: "trayecto" | "ida_regreso"; pax_desde?: number | null; pax_hasta?: number | null; precio: number; created_at?: string };
        Update: Partial<Database["public"]["Tables"]["servicio_precio_alcance"]["Insert"]>;
        Relationships: [
          { foreignKeyName: "servicio_precio_alcance_servicio_temporada_id_fkey"; columns: ["servicio_temporada_id"]; isOneToOne: false; referencedRelation: "servicio_temporadas"; referencedColumns: ["id"] },
        ];
      };
      rangos_edad: {
        Row: { id: number; denominacion: string; edad_min: number; edad_max: number; activo: boolean; created_at: string };
        Insert: { id?: number; denominacion: string; edad_min?: number; edad_max?: number; activo?: boolean; created_at?: string };
        Update: Partial<Database["public"]["Tables"]["rangos_edad"]["Insert"]>;
        Relationships: [];
      };
      armado_paquetes: {
        Row: {
          id: number;
          nombre: string;
          activo: boolean;
          tipo: Database["public"]["Enums"]["tarifario_modulo"];
          noches: number;
          destino_id: number | null;
          fecha_compra_inicio: string | null;
          fecha_compra_fin: string | null;
          fecha_viaje_inicio: string | null;
          fecha_viaje_fin: string | null;
          pct_mk: number;
          pvp_infante_fijo: number | null;
          impuesto_tipo: Database["public"]["Enums"]["impuesto_tipo"];
          impuesto_fijo: number;
          moneda: string;
          imagen_url: string | null;
          notas: string | null;
          created_at: string;
          updated_at: string;
          // condicion_pago_* / restriccion_comercial = migración 164. El CHECK
          // real de esta tabla (armado_paquetes_restriccion_check) solo admite
          // 'normal' | 'promocional_no_reembolsable_no_endosable'.
          condicion_pago_tipo: string;
          condicion_pago_pct_inicial: number | null;
          condicion_pago_dias_saldo: number | null;
          restriccion_comercial: string;
          // Descripción manual del paquete (migración 169) — texto libre, un
          // elemento por línea, compartido por todos los hoteles/opciones del
          // paquete. Reemplaza la generación automática de "Incluye".
          programa_incluye: string | null;
          programa_no_incluye: string | null;
          programa_tarifas_especiales: string | null;
          programa_condiciones_comerciales: string | null;
          // Migración 181 — publicación atómica del tarifario. Ver el
          // comentario largo en la migración para el contrato completo de
          // cada columna; ningún lector público las consulta todavía (fase 1
          // es solo infraestructura de escritura).
          tarifario_revision_fuente: number;
          tarifario_revision_publicada: number | null;
          tarifario_generacion: number;
          tarifario_generacion_publicada: number | null;
          tarifario_estado: string;
          tarifario_error: string | null;
          // Migración 352: true solo cuando tarifario_estado='fallido' vino de una regeneración EN SEGUNDO PLANO (hotel/bloqueo/
          // servicio/vuelo editado), nunca de un click manual de «Generar tarifario». Se apaga sola al volver a 'listo'.
          tarifario_fallo_automatico: boolean;
          // Migración 256: qué se dejó de publicar por falta de vigencia (incluidos por salida, opcionales ocultos/parciales). null = nada omitido.
          tarifario_diagnostico: string | null;
          tarifario_actualizado_en: string | null;
          tarifario_snapshot_publicable: boolean;
          // Migración 220 (#67) — check por paquete: false = solo el destino
          // comercial; true = destino comercial + alternativas elegidas del
          // MISMO país (tabla armado_paquete_destinos_aereos).
          destinos_aereos_alternativos: boolean;
          // Migración 227 (#63): modo de oferta del paquete. 'legacy' = el de siempre; 'cop_trm_63' = tarifario en COP
          // con la TRM del paquete. Desde la 233 (#93) la TRM puede ser NULL: solo se exige si alguna fuente está en USD.
          modo_oferta: string;
          trm_oferta: number | null;
          // Migración 233 (#90 D): moneda de publicación ELEGIDA ('COP' | 'USD'); NULL = sin elegir. El modo 63 solo admite COP.
          moneda_publicacion: string | null;
          // Migración 227 (#63): contador de cambios de proveedor/retención/reglas de hotel (sube en la misma transacción).
          p63_rev_costos: number;
        };
        Insert: {
          id?: number;
          nombre: string;
          activo?: boolean;
          tipo?: Database["public"]["Enums"]["tarifario_modulo"];
          noches?: number;
          destino_id?: number | null;
          fecha_compra_inicio?: string | null;
          fecha_compra_fin?: string | null;
          fecha_viaje_inicio?: string | null;
          fecha_viaje_fin?: string | null;
          pct_mk?: number;
          pvp_infante_fijo?: number | null;
          impuesto_tipo?: Database["public"]["Enums"]["impuesto_tipo"];
          impuesto_fijo?: number;
          moneda?: string;
          imagen_url?: string | null;
          notas?: string | null;
          created_at?: string;
          updated_at?: string;
          condicion_pago_tipo?: string;
          condicion_pago_pct_inicial?: number | null;
          condicion_pago_dias_saldo?: number | null;
          restriccion_comercial?: string;
          programa_incluye?: string | null;
          programa_no_incluye?: string | null;
          programa_tarifas_especiales?: string | null;
          programa_condiciones_comerciales?: string | null;
          // Migración 181 — normalmente nunca se insertan a mano (los
          // escriben los triggers/RPC); se declaran opcionales solo para que
          // el tipo compile si algún día hace falta un insert de prueba.
          tarifario_revision_fuente?: number;
          tarifario_revision_publicada?: number | null;
          tarifario_generacion?: number;
          tarifario_generacion_publicada?: number | null;
          tarifario_estado?: string;
          tarifario_error?: string | null;
          tarifario_fallo_automatico?: boolean;
          tarifario_diagnostico?: string | null;
          tarifario_actualizado_en?: string | null;
          tarifario_snapshot_publicable?: boolean;
          destinos_aereos_alternativos?: boolean;
          modo_oferta?: string;
          trm_oferta?: number | null;
          moneda_publicacion?: string | null;
          p63_rev_costos?: number;
        };
        Update: Partial<Database["public"]["Tables"]["armado_paquetes"]["Insert"]>;
        Relationships: [];
      };
      // Migración 220 (#67) — destinos de llegada ALTERNATIVOS elegidos para un
      // paquete (solo cuenta cuando armado_paquetes.destinos_aereos_alternativos
      // es true). El destino comercial NO se guarda aquí: siempre es el del paquete.
      armado_paquete_destinos_aereos: {
        Row: { paquete_id: number; destino_id: number; creado_en: string };
        Insert: { paquete_id: number; destino_id: number; creado_en?: string };
        Update: Partial<Database["public"]["Tables"]["armado_paquete_destinos_aereos"]["Insert"]>;
        Relationships: [];
      };
      armado_vuelos: {
        Row: { paquete_id: number; bloqueo_id: number; aplica_mk: boolean; ta: number };
        Insert: { paquete_id: number; bloqueo_id: number; aplica_mk?: boolean; ta?: number };
        Update: Partial<Database["public"]["Tables"]["armado_vuelos"]["Insert"]>;
        Relationships: [];
      };
      armado_hoteles: {
        // `prioridad` (migración 183): null = no recomendado; 1-6 = recomendado
        // con esa prioridad DENTRO de este paquete (nunca global al hotel).
        Row: { id: number; paquete_id: number; hotel_id: number; categorias: string[] | null; regimenes: string[] | null; prioridad: number | null };
        Insert: { id?: number; paquete_id: number; hotel_id: number; categorias?: string[] | null; regimenes?: string[] | null; prioridad?: number | null };
        Update: Partial<Database["public"]["Tables"]["armado_hoteles"]["Insert"]>;
        Relationships: [];
      };
      // Migración 270 (#120): neta del hotel a solicitud + precio congelado. Solo la escribe la RPC cargar_neta_solicitud.
      cotizacion_tarifa_solicitud: {
        Row: { id: number; cotizacion_id: number; item_ref: string; tenant: string; paquete_id: number; hotel_id: number; neta: number; moneda: string; pct_mk: number; precio_venta: number; cargada_por: string | null; cargada_en: string;
          // Migración 271: elección de reparto (privada). Infante siempre 0.
          modo: "adultos" | "distribuir"; adultos: number; ninos: number; infantes: number; neta_adulto: number; neta_nino: number; neta_infante: number };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      armado_servicios: {
        Row: { id: number; paquete_id: number; servicio_id: number; modo: string; incluido: boolean };
        Insert: { id?: number; paquete_id: number; servicio_id: number; modo?: string; incluido?: boolean };
        Update: Partial<Database["public"]["Tables"]["armado_servicios"]["Insert"]>;
        Relationships: [];
      };
      // Migración 258: servicios incluidos horneados en el precio de cada salida publicada (evidencia contra filas antiguas). Solo service-role.
      tarifario_composicion_publicada: {
        Row: { paquete_id: number; fecha_ida: string; generacion: number; regla: number; servicios_incluidos: Json; registrado_en: string };
        Insert: { paquete_id: number; fecha_ida: string; generacion: number; regla: number; servicios_incluidos?: Json; registrado_en?: string };
        Update: Partial<Database["public"]["Tables"]["tarifario_composicion_publicada"]["Insert"]>;
        Relationships: [];
      };
      // Migración 260 — filas de `tarifario_resultado` ocultadas manualmente (ej. por un cierre general, migración 315). Sin FK a `tarifario_resultado`
      // a propósito (evita el costo de un cascade en borrados masivos). Sin grants a anon/authenticated: solo RPC SECURITY DEFINER o service-role.
      tarifario_fila_oculta: {
        Row: { fila_id: number; paquete_id: number; revision: number; motivo: string | null; creado_en: string };
        Insert: { fila_id: number; paquete_id: number; revision: number; motivo?: string | null; creado_en?: string };
        Update: Partial<Database["public"]["Tables"]["tarifario_fila_oculta"]["Insert"]>;
        Relationships: [];
      };
      tarifario_resultado: {
        Row: {
          id: number;
          paquete_id: number;
          paquete_nombre: string | null;
          paquete_activo: boolean;
          modulo: Database["public"]["Enums"]["tarifario_modulo"];
          bloqueo_id: number | null;
          bloqueo_label: string | null;
          empaquetado_id: number | null;
          hotel_id: number | null;
          hotel_nombre: string | null;
          servicio_id: number | null;
          servicio_nombre: string | null;
          destino_id: number | null;
          destino_nombre: string | null;
          categoria: string | null;
          regimen: string | null;
          acomodacion: Database["public"]["Enums"]["acomodacion_tipo"] | null;
          noches: number | null;
          fecha_ida: string | null;
          fecha_regreso: string | null;
          pax_desde: number | null;
          pax_hasta: number | null;
          tipo_tarifa: string | null;
          base_comisionable: number;
          impuesto: number;
          precio_pvp: number;
          descripcion: string | null;
          recargo_individual: number | null;
          moneda: string;
          salida_id: number | null;
          created_at: string;
          // Migración 180 (PROPUESTA — no aplicada todavía en ningún
          // entorno). Procedencia REAL del precio publicado — NUNCA se
          // reconstruye desde `fecha_ida` (en `masBarato` puede venir de
          // cualquier fecha de la ventana). NULL = fila generada antes de la
          // migración o de un código anterior, sin procedencia calculada.
          temporada_ganadora: string | null;
          es_promocion: boolean | null;
          precio_final_autoritativo: boolean | null;
          // Ampliación de la migración 180 (PROPUESTA — no aplicada):
          // procedencia deduplicada de TODAS las noches que aportaron al
          // total (nunca solo el checkin) — jsonb array de
          // `{temporada, es_promocion, precio_final_autoritativo}` (ver
          // lib/tarifario/procedenciaTarifario.ts). `temporada_ganadora`/
          // `es_promocion`/`precio_final_autoritativo` de arriba solo se
          // pueblan cuando hay UNA sola identidad (`procedencia_mixta =
          // false`); con 2+ quedan NULL y `procedencia_mixta = true`.
          procedencia_temporadas: Json | null;
          procedencia_mixta: boolean;
          // Migración 256: tramos [{desde,hasta}] donde un servicio opcional se ofrece (null = todas las fechas del viaje del paquete).
          fechas_disponibles: Json | null;
          // Migración 302 (#43/#60 entrega 6): entrada de la estadía que justifica el «desde» de una porción con grupos (salida = entrada + noches).
          desde_entrada: string | null;
          // Migración 226: precio de un MENOR DE 2 AÑOS (fee de infante del vuelo
          // + servicios con su precio de infante + hotel de la clase del menor).
          // En filas de servicio persona = PVP del infante. NULL = la fila se
          // publicó antes de la 226 (hay que regenerar) o no aplica (habitación adulta).
          precio_pvp_menor2: number | null;
          precio_pvp_sin_fijo: number | null;
          precio_pvp_menor2_sin_fijo: number | null;
          generacion: number | null;
          revision_fuente: number | null;
          lote: number | null;
        };
        Insert: {
          id?: number;
          paquete_id: number;
          precio_pvp_menor2?: number | null;
          precio_pvp_sin_fijo?: number | null;
          precio_pvp_menor2_sin_fijo?: number | null;
          // Publicación por lotes (migración 260): generación, revisión de fuente con la que se calculó y lote. El neto de hotel NO es columna de esta tabla.
          generacion?: number | null;
          revision_fuente?: number | null;
          lote?: number | null;
          moneda?: string;
          salida_id?: number | null;
          paquete_nombre?: string | null;
          paquete_activo?: boolean;
          pax_desde?: number | null;
          pax_hasta?: number | null;
          tipo_tarifa?: string | null;
          modulo: Database["public"]["Enums"]["tarifario_modulo"];
          bloqueo_id?: number | null;
          bloqueo_label?: string | null;
          empaquetado_id?: number | null;
          hotel_id?: number | null;
          hotel_nombre?: string | null;
          servicio_id?: number | null;
          servicio_nombre?: string | null;
          destino_id?: number | null;
          destino_nombre?: string | null;
          categoria?: string | null;
          regimen?: string | null;
          acomodacion?: Database["public"]["Enums"]["acomodacion_tipo"] | null;
          noches?: number | null;
          fecha_ida?: string | null;
          fecha_regreso?: string | null;
          base_comisionable?: number;
          impuesto?: number;
          precio_pvp?: number;
          descripcion?: string | null;
          recargo_individual?: number | null;
          created_at?: string;
          temporada_ganadora?: string | null;
          es_promocion?: boolean | null;
          precio_final_autoritativo?: boolean | null;
          procedencia_temporadas?: Json | null;
          procedencia_mixta?: boolean;
          fechas_disponibles?: Json | null;
          desde_entrada?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["tarifario_resultado"]["Insert"]>;
        Relationships: [];
      };
      // Migración 213: lista comercial fija de destinos de programas (manual).
      programa_destinos_fijos: {
        Row: {
          id: number;
          nombre: string;
          es_provisional: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: number;
          nombre: string;
          es_provisional?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["programa_destinos_fijos"]["Insert"]>;
        Relationships: [];
      };
      programas: {
        Row: {
          id: number;
          proveedor_id: number | null;
          nombre: string;
          subtitulo: string | null;
          dias: number | null;
          noches: number | null;
          moneda: string;
          salidas: string | null;
          vigencia_desde: string | null;
          vigencia_hasta: string | null;
          min_pax: number | null;
          max_pax: number | null;
          pct_mk: number;
          pct_fee_tarjeta: number;
          nino_edad_max: number | null;
          nino_valor_servicios: number | null;
          edad_nino_min: number;
          edad_nino_max: number;
          edad_infante_max: number;
          texto_condiciones: string | null;
          texto_cancelacion: string | null;
          texto_pagos: string | null;
          notas: string | null;
          highlights: string[];
          desde_precio: number | null;
          incluye_aereo: boolean;
          tipo_transporte: string;
          portada_url: string | null;
          flyer_url: string | null;
          historia_url: string | null;
          asistencia_medica_dia: number;
          modo_precio: string;
          video_url: string | null;
          activo: boolean;          publicado: boolean;
          destino_fijo_id: number | null;
          proveedor_asistencia_id: number | null;
          regla_comisionable: boolean;
          regla_comisionable_modo: string;
          regla_comisionable_valor: number | null;
          regla_comisionable_pct_comision: number | null;
          regla_comisionable_modalidad_mk: string;
          regla_comisionable_impuesto_por_acomodacion: boolean;
          created_at: string;
          updated_at: string;
          // condicion_pago_* / restriccion_comercial = migración 164. El CHECK
          // real de esta tabla (programas_restriccion_check) solo admite
          // 'normal' | 'promocional_no_reembolsable_no_endosable'.
          condicion_pago_tipo: string;
          condicion_pago_pct_inicial: number | null;
          condicion_pago_dias_saldo: number | null;
          restriccion_comercial: string;
          // Migración 355: % (0-1, default 0.5) de la comisión que el proveedor
          // paga a D'spacios que le corresponde al aliado B2B.
          pct_participacion_b2b: number;
          // Migración 360: 'neto' (default) | 'pvp_proveedor'. Solo tiene efecto
          // cuando modo_precio = 'categoria' (ver programa_precios.pvp_proveedor).
          modo_precio_matriz: string;
        };
        Insert: {
          id?: number;
          proveedor_id?: number | null;
          nombre: string;
          subtitulo?: string | null;
          dias?: number | null;
          noches?: number | null;
          moneda?: string;
          salidas?: string | null;
          vigencia_desde?: string | null;
          vigencia_hasta?: string | null;
          min_pax?: number | null;
          max_pax?: number | null;
          pct_mk?: number;
          pct_fee_tarjeta?: number;
          nino_edad_max?: number | null;
          nino_valor_servicios?: number | null;
          edad_nino_min?: number;
          edad_nino_max?: number;
          edad_infante_max?: number;
          texto_condiciones?: string | null;
          texto_cancelacion?: string | null;
          texto_pagos?: string | null;
          notas?: string | null;
          highlights?: string[];
          desde_precio?: number | null;
          incluye_aereo?: boolean;
          tipo_transporte?: string;
          portada_url?: string | null;
          flyer_url?: string | null;
          historia_url?: string | null;
          asistencia_medica_dia?: number;
          modo_precio?: string;
          video_url?: string | null;
          activo?: boolean;
          publicado?: boolean;
          destino_fijo_id?: number | null;
          proveedor_asistencia_id?: number | null;
          regla_comisionable?: boolean;
          regla_comisionable_modo?: string;
          regla_comisionable_valor?: number | null;
          regla_comisionable_pct_comision?: number | null;
          regla_comisionable_modalidad_mk?: string;
          regla_comisionable_impuesto_por_acomodacion?: boolean;
          created_at?: string;
          updated_at?: string;
          condicion_pago_tipo?: string;
          condicion_pago_pct_inicial?: number | null;
          condicion_pago_dias_saldo?: number | null;
          restriccion_comercial?: string;
          pct_participacion_b2b?: number;
          modo_precio_matriz?: string;
        };
        Update: Partial<Database["public"]["Tables"]["programas"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "programas_destino_fijo_fk";
            columns: ["destino_fijo_id"];
            isOneToOne: false;
            referencedRelation: "programa_destinos_fijos";
            referencedColumns: ["id"];
          },
        ];
      };
      // Migración 244 (#88): programas por hotel y vigencia con noches adicionales.
      programa_hoteles: {
        Row: {
          id: number;
          programa_id: number;
          orden: number;
          nombre: string;
          zona: string | null;
          tipo_habitacion: string | null;
          max_pax_habitacion: number | null;
          max_menores_habitacion: number | null;
          proveedor_id: number | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          programa_id: number;
          orden?: number;
          nombre: string;
          zona?: string | null;
          tipo_habitacion?: string | null;
          max_pax_habitacion?: number | null;
          max_menores_habitacion?: number | null;
          proveedor_id?: number | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["programa_hoteles"]["Insert"]>;
        Relationships: [];
      };
      programa_hotel_precios: {
        Row: {
          id: number;
          hotel_id: number;
          desde: string;
          hasta: string;
          modalidad_servicios: string;
          bajo_solicitud: boolean;
          neto_sencilla: number | null;
          neto_doble: number | null;
          neto_triple: number | null;
          neto_multiple: number | null;
          neto_nino: number | null;
          pvp_proveedor_sencilla: number | null;
          pvp_proveedor_doble: number | null;
          pvp_proveedor_triple: number | null;
          pvp_proveedor_multiple: number | null;
          pvp_proveedor_nino: number | null;
        };
        Insert: {
          id?: number;
          hotel_id: number;
          desde: string;
          hasta: string;
          modalidad_servicios: string;
          bajo_solicitud?: boolean;
          neto_sencilla?: number | null;
          neto_doble?: number | null;
          neto_triple?: number | null;
          neto_multiple?: number | null;
          neto_nino?: number | null;
          pvp_proveedor_sencilla?: number | null;
          pvp_proveedor_doble?: number | null;
          pvp_proveedor_triple?: number | null;
          pvp_proveedor_multiple?: number | null;
          pvp_proveedor_nino?: number | null;
        };
        Update: Partial<Database["public"]["Tables"]["programa_hotel_precios"]["Insert"]>;
        Relationships: [];
      };
      programa_hotel_noches: {
        Row: {
          id: number;
          hotel_id: number;
          desde: string;
          hasta: string;
          unidad_cobro: string;
          neto_sencilla: number | null;
          neto_doble: number | null;
          neto_triple: number | null;
          neto_multiple: number | null;
          neto_nino: number | null;
          pvp_proveedor_sencilla: number | null;
          pvp_proveedor_doble: number | null;
          pvp_proveedor_triple: number | null;
          pvp_proveedor_multiple: number | null;
          pvp_proveedor_nino: number | null;
        };
        Insert: {
          id?: number;
          hotel_id: number;
          desde: string;
          hasta: string;
          unidad_cobro: string;
          neto_sencilla?: number | null;
          neto_doble?: number | null;
          neto_triple?: number | null;
          neto_multiple?: number | null;
          neto_nino?: number | null;
          pvp_proveedor_sencilla?: number | null;
          pvp_proveedor_doble?: number | null;
          pvp_proveedor_triple?: number | null;
          pvp_proveedor_multiple?: number | null;
          pvp_proveedor_nino?: number | null;
        };
        Update: Partial<Database["public"]["Tables"]["programa_hotel_noches"]["Insert"]>;
        Relationships: [];
      };
      contrato_programa_estancia: {
        Row: {
          numero_contrato: string;
          programa_id: number | null;
          hotel_id: number | null;
          hotel_nombre: string;
          zona: string | null;
          tipo_habitacion: string | null;
          modalidad_servicios: string;
          moneda: string;
          fecha_entrada: string;
          noches_incluidas: number;
          noches_adicionales: number;
          fecha_regreso: string;
          base_vigencia_desde: string;
          base_vigencia_hasta: string;
          habitaciones: Json;
          ninos: number;
          infantes: number;
          precio_base: number;
          precio_noches: number;
          noches: Json;
          itinerario: Json;
          created_at: string;
        };
        Insert: {
          numero_contrato: string;
          programa_id?: number | null;
          hotel_id?: number | null;
          hotel_nombre: string;
          zona?: string | null;
          tipo_habitacion?: string | null;
          modalidad_servicios: string;
          moneda: string;
          fecha_entrada: string;
          noches_incluidas: number;
          noches_adicionales?: number;
          fecha_regreso: string;
          base_vigencia_desde: string;
          base_vigencia_hasta: string;
          habitaciones?: Json;
          ninos?: number;
          infantes?: number;
          precio_base: number;
          precio_noches?: number;
          noches?: Json;
          itinerario?: Json;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["contrato_programa_estancia"]["Insert"]>;
        Relationships: [];
      };
      contrato_programa_estancia_costo: {
        Row: {
          numero_contrato: string;
          moneda: string;
          neto_base: number;
          neto_noches: number;
          asistencia_noches: number;
          detalle_noches: Json;
          proveedor_noches_id: number | null;
          asistencia_total: number;
          proveedor_asistencia_id: number | null;
          trm_costo: number | null;
          created_at: string;
        };
        Insert: {
          numero_contrato: string;
          moneda: string;
          neto_base: number;
          neto_noches?: number;
          asistencia_noches?: number;
          detalle_noches?: Json;
          proveedor_noches_id?: number | null;
          asistencia_total?: number;
          proveedor_asistencia_id?: number | null;
          trm_costo?: number | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["contrato_programa_estancia_costo"]["Insert"]>;
        Relationships: [];
      };
      programa_salidas: {
        Row: {
          id: number;
          programa_id: number;
          orden: number;
          etiqueta: string | null;
          fecha_desde: string | null;
          fecha_hasta: string | null;
          noches: number | null;
          columna: string | null;
          neto_sencilla: number | null;
          neto_doble: number | null;
          neto_triple: number | null;
          neto_multiple: number | null;
          neto_nino: number | null;
          bajo_solicitud: boolean;
          tarifa_sencilla: number | null;
          tarifa_doble: number | null;
          tarifa_triple: number | null;
          tarifa_multiple: number | null;
          impuesto_sencilla: number | null;
          impuesto_doble: number | null;
          impuesto_triple: number | null;
          impuesto_multiple: number | null;
          pvp_proveedor_sencilla: number | null;
          pvp_proveedor_doble: number | null;
          pvp_proveedor_triple: number | null;
          pvp_proveedor_multiple: number | null;
          pvp_proveedor_nino: number | null;
        };
        Insert: {
          id?: number;
          programa_id: number;
          orden?: number;
          etiqueta?: string | null;
          fecha_desde?: string | null;
          fecha_hasta?: string | null;
          noches?: number | null;
          columna?: string | null;
          neto_sencilla?: number | null;
          neto_doble?: number | null;
          neto_triple?: number | null;
          neto_multiple?: number | null;
          neto_nino?: number | null;
          bajo_solicitud?: boolean;
          tarifa_sencilla?: number | null;
          tarifa_doble?: number | null;
          tarifa_triple?: number | null;
          tarifa_multiple?: number | null;
          impuesto_sencilla?: number | null;
          impuesto_doble?: number | null;
          impuesto_triple?: number | null;
          impuesto_multiple?: number | null;
          pvp_proveedor_sencilla?: number | null;
          pvp_proveedor_doble?: number | null;
          pvp_proveedor_triple?: number | null;
          pvp_proveedor_multiple?: number | null;
          pvp_proveedor_nino?: number | null;
        };
        Update: Partial<Database["public"]["Tables"]["programa_salidas"]["Insert"]>;
        Relationships: [];
      };
      programa_ciudades: {
        Row: {
          id: number;
          programa_id: number;
          orden: number;
          nombre: string;
          codigo_iata: string | null;
          noches: number;
          alojamiento_previsto: string | null;
        };
        Insert: {
          id?: number;
          programa_id: number;
          orden?: number;
          nombre: string;
          codigo_iata?: string | null;
          noches?: number;
          alojamiento_previsto?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["programa_ciudades"]["Insert"]>;
        Relationships: [];
      };
      programa_dias: {
        Row: {
          id: number;
          programa_id: number;
          dia: number;
          tipo_tramo: "dia" | "traslado_previo" | "traslado_posterior";
          titulo: string | null;
          desayuno: boolean;
          almuerzo: boolean;
          cena: boolean;
          descripcion: string | null;
        };
        Insert: {
          id?: number;
          programa_id: number;
          dia: number;
          tipo_tramo?: "dia" | "traslado_previo" | "traslado_posterior";
          titulo?: string | null;
          desayuno?: boolean;
          almuerzo?: boolean;
          cena?: boolean;
          descripcion?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["programa_dias"]["Insert"]>;
        Relationships: [];
      };
      programa_categorias: {
        Row: {
          id: number;
          programa_id: number;
          orden: number;
          nombre: string | null;
        };
        Insert: {
          id?: number;
          programa_id: number;
          orden?: number;
          nombre?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["programa_categorias"]["Insert"]>;
        Relationships: [];
      };
      programa_categoria_hoteles: {
        Row: {
          id: number;
          categoria_id: number;
          ciudad: string;
          hotel: string | null;
          orden: number;
        };
        Insert: {
          id?: number;
          categoria_id: number;
          ciudad: string;
          hotel?: string | null;
          orden?: number;
        };
        Update: Partial<Database["public"]["Tables"]["programa_categoria_hoteles"]["Insert"]>;
        Relationships: [];
      };
      programa_precios: {
        Row: {
          id: number;
          categoria_id: number;
          acomodacion: string;
          neto: number | null;
          bajo_solicitud: boolean;
          // Migración 360: precio de venta cargado por el proveedor (modalidad
          // programas.modo_precio_matriz = 'pvp_proveedor'). Dato propio, nunca
          // derivado de `neto`.
          pvp_proveedor: number | null;
        };
        Insert: {
          id?: number;
          categoria_id: number;
          acomodacion: string;
          neto?: number | null;
          bajo_solicitud?: boolean;
          pvp_proveedor?: number | null;
        };
        Update: Partial<Database["public"]["Tables"]["programa_precios"]["Insert"]>;
        Relationships: [];
      };
      programa_inclusiones: {
        Row: {
          id: number;
          programa_id: number;
          ciudad: string | null;
          tipo: string;
          texto: string;
          orden: number;
        };
        Insert: {
          id?: number;
          programa_id: number;
          ciudad?: string | null;
          tipo: string;
          texto: string;
          orden?: number;
        };
        Update: Partial<Database["public"]["Tables"]["programa_inclusiones"]["Insert"]>;
        Relationships: [];
      };
      programa_tours: {
        Row: {
          id: number;
          programa_id: number;
          ciudad: string | null;
          nombre: string;
          precio: number | null;
          min_pax: number;
          dias_operacion: string | null;
          descripcion: string | null;
          orden: number;
        };
        Insert: {
          id?: number;
          programa_id: number;
          ciudad?: string | null;
          nombre: string;
          precio?: number | null;
          min_pax?: number;
          dias_operacion?: string | null;
          descripcion?: string | null;
          orden?: number;
        };
        Update: Partial<Database["public"]["Tables"]["programa_tours"]["Insert"]>;
        Relationships: [];
      };
      /** Migración 367 (#461): servicios adicionales del catálogo configurados por programa (origen explícito de la inclusión, margen propio). */
      programa_servicios: {
        Row: { id: number; programa_id: number; servicio_id: number; origen: string; modo: string; pct_mk: number | null; orden: number };
        Insert: { id?: number; programa_id: number; servicio_id: number; origen?: string; modo?: string; pct_mk?: number | null; orden?: number };
        Update: Partial<Database["public"]["Tables"]["programa_servicios"]["Insert"]>;
        Relationships: [];
      };
      programa_blackouts: {
        Row: {
          id: number;
          programa_id: number;
          fecha_inicio: string | null;
          fecha_fin: string | null;
          motivo: string | null;
          ciudad: string | null;
          /** Migración 246 (#409): 'entrada' (solo la fecha de entrada) | 'viaje' (cualquier día del viaje). */
          alcance: string;
        };
        Insert: {
          id?: number;
          programa_id: number;
          fecha_inicio?: string | null;
          fecha_fin?: string | null;
          motivo?: string | null;
          ciudad?: string | null;
          alcance?: string;
        };
        Update: Partial<Database["public"]["Tables"]["programa_blackouts"]["Insert"]>;
        Relationships: [];
      };
      cotizaciones: {
        Row: {
          id: number;
          codigo: string;
          tipo: string;
          created_at: string;
          estado: string;
          payload: Json | null;
          detalle: Json | null;
          cliente: string | null;
          cliente_documento: string | null;
          destino: string | null;
          hotel: string | null;
          modulo: string | null;
          plan_nombre: string | null;
          pax: number | null;
          precio_venta: number | null;
          moneda: string | null;
          fecha_salida: string | null;
          fecha_regreso: string | null;
          vigencia_hasta: string | null;
          paquete_armado_id: number | null;
          asesor: string | null;
          creado_por: string | null;
          numero_contrato: string | null;
          clave_envio: string | null;
          huella_envio: string | null;
          actor_envio: string | null;
          share_token: string;
          // Nullable durante la fase aditiva (migración 153); la 154 la
          // cierra a NOT NULL. Todo INSERT nuevo debe estamparla igual.
          tenant: string | null;
          // ── Condiciones de pago por componente (migración 164) ──
          // Se estampan al CONGELAR la cotización (1er pago previo): el snapshot
          // congelado del monto mínimo exigido y la moneda/TRM/precio del
          // momento. `condicion_pago_congelada_en` es el candado: el trigger 164
          // bloquea alterar `cotizacion_condiciones` una vez estampado.
          condicion_pago_congelada_en: string | null; // timestamptz
          moneda_congelada: string | null;
          trm_autoritativa: number | null; // numeric, default 1
          precio_total_congelado: number | null;
          monto_exigido_total: number | null;
          monto_exigido_total_cop: number | null;
          pct_efectivo_informativo: number | null; // solo informativo (0..100)
          // ── Cotizaciones comparativas (migración 211, #35) ──
          // modo 'comparativa' = MADRE (tipo comparativa_*): nunca se cobra ni
          // se convierte, precio_venta SIEMPRE null. Las columnas de enlace
          // (cotizacion_origen_id…) solo existen en la HIJA y solo las escribe
          // la RPC: la API las rechaza (trigger). NO hay estado 'elegida'.
          modo: string; // 'simple' | 'comparativa'
          version: number;
          sello_economico: string | null;
          aliado_id: number | null;
          propietario_id: string | null;
          creado_por_id: string | null;
          cotizacion_origen_id: number | null;
          opcion_ref: string | null;
          acomodacion_ref: string | null;
          madre_version: number | null;
          madre_sello: string | null;
          vigencia_tope: string | null; // date
          // ── Edición de servicios (migración 216, #39) ──
          // Revisión económica propia: sube sola ante cualquier cambio de precio,
          // servicios, recobro o niños. La API no la puede fijar (disparador).
          economico_rev: number;
        };
        Insert: {
          id?: number;
          codigo?: string;
          tipo?: string;
          clave_envio?: string | null;
          huella_envio?: string | null;
          actor_envio?: string | null;
          share_token?: string;
          created_at?: string;
          estado?: string;
          payload?: Json | null;
          detalle?: Json | null;
          cliente?: string | null;
          cliente_documento?: string | null;
          destino?: string | null;
          hotel?: string | null;
          modulo?: string | null;
          plan_nombre?: string | null;
          pax?: number | null;
          precio_venta?: number | null;
          moneda?: string | null;
          fecha_salida?: string | null;
          fecha_regreso?: string | null;
          vigencia_hasta?: string | null;
          paquete_armado_id?: number | null;
          asesor?: string | null;
          creado_por?: string | null;
          numero_contrato?: string | null;
          tenant?: string | null;
          condicion_pago_congelada_en?: string | null;
          moneda_congelada?: string | null;
          trm_autoritativa?: number | null;
          precio_total_congelado?: number | null;
          monto_exigido_total?: number | null;
          monto_exigido_total_cop?: number | null;
          pct_efectivo_informativo?: number | null;
        };
        Update: Partial<Database["public"]["Tables"]["cotizaciones"]["Insert"]>;
        Relationships: [];
      };
      cotizacion_servicios: {
        Row: {
          id: number;
          cotizacion_id: number;
          orden: number;
          tipo_servicio: string;
          plataforma: string | null;
          nombre_servicio: string | null;
          proveedor: string | null;
          costo_neto: number;
          modo: string;
          pct_markup: number;
          ta: number;
          valor: number;
          created_at: string;
          opcion_ref: string | null; // 211: solo filas 'hotel' de una comparativa
        };
        Insert: {
          id?: number;
          cotizacion_id: number;
          orden?: number;
          tipo_servicio: string;
          plataforma?: string | null;
          nombre_servicio?: string | null;
          proveedor?: string | null;
          costo_neto?: number;
          modo?: string;
          pct_markup?: number;
          ta?: number;
          valor?: number;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["cotizacion_servicios"]["Insert"]>;
        Relationships: [];
      };
      // ── Cotizaciones comparativas (migración 211, #35) ───────────────────
      // Todas con RLS activo. La API solo LEE (opciones/eventos/solicitudes,
      // personal interno por tenant); `validaciones` no la lee nadie salvo el
      // servidor. Toda escritura pasa por las RPC SECURITY DEFINER.
      cotizacion_opciones: {
        Row: {
          id: number;
          cotizacion_id: number;
          tenant: string;
          opcion_ref: string; // 'A' | 'B' | 'C'
          acomodacion_ref: string; // 'unica' en manual; 'sencilla' | 'doble' | … en tarifario
          version: number;
          orden: number;
          etiqueta: string;
          moneda: string;
          tarifa_persona: number | null;
          total: number;
          resumen_publico: Json; // sin netos ni proveedores
          plantilla_hija: Json;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      // Migración 216 (#39). Historial de ediciones de una cotización dinámica,
      // con motivo. Solo inserción y solo desde las RPC de edición.
      cotizacion_ediciones: {
        Row: {
          id: number;
          cotizacion_id: number;
          tenant: string;
          tipo: string; // 'servicios' | 'recobro_ninos'
          actor_id: string;
          actor_rol: string;
          motivo: string;
          rev_anterior: number;
          rev_nueva: number;
          precio_anterior: number | null;
          precio_nuevo: number | null;
          antes: Json;
          despues: Json;
          creado_en: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      cotizacion_comparativa_eventos: {
        Row: {
          id: number;
          cotizacion_id: number;
          tenant: string;
          tipo: string;
          hija_id: number | null;
          opcion_ref: string | null;
          acomodacion_ref: string | null;
          version: number | null;
          actor_tipo: string | null;
          actor_id: string | null;
          validacion_id: string | null;
          solicitud_id: number | null;
          clave: string | null;
          huella: string | null;
          detalle: Json | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      cotizacion_comparativa_solicitudes: {
        Row: {
          id: number;
          cotizacion_id: number;
          tenant: string;
          opcion_ref: string;
          acomodacion_ref: string;
          version: number;
          estado: string; // 'pendiente' | 'atendida' | 'rechazada' | 'cancelada' | 'superada'
          contacto_nombre: string;
          contacto_telefono: string | null;
          contacto_email: string | null;
          nota: string | null;
          hija_id: number | null;
          verificada_por: string | null;
          motivo: string | null;
          created_at: string;
          updated_at: string;
          atendida_en: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      // ── #50 (migración 222): sello de la modalidad PVP/NETO de la hija manual ──
      // Solo lectura para service_role; las escribe `p50_priv.sellar_hija`.
      // Migración 286 (#97): acuerdo de comisión del aliado (solo inserción). Solo lectura con service_role.
      comision_plan: {
        Row: {
          id: number; cotizacion_id: number | null; numero_contrato: string | null; contrato_uid: string | null;
          version: number; tenant: string; economico_rev: number; aliado_id: number; tipo_asesor: "agencia" | "freelance"; moneda: "COP" | "USD";
          pvp_total: number; bnc: number; recobro_total: number; recobro_aliado: number; base_comision: number; pct_comision: number; pct_origen: "aliado" | "general" | "defecto";
          comision_ordinaria: number; total_aliado: number; creado_por_id: string | null; creado_en: string;
          /** Migración 351: "historica" = siempre al peso/unidad entera (planes de antes de esta migración, backfilleados vía default de columna); "actual" = USD al centavo, el resto al peso. */
          redondeo_regla: "historica" | "actual";
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      /** Migración 351: fila única — momento en que se activó el redondeo de comisión ordinaria por moneda. */
      corte_regla_ordinaria: {
        Row: { id: boolean; fijado_en: string };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      cotizacion_neto: {
        Row: {
          cotizacion_id: number;
          tenant: string;
          modalidad: "pvp" | "neto";
          reconoce_recobro: boolean | null;
          aliado_id: number | null;
          tipo_asesor: "interno" | "agencia" | "freelance";
          moneda: string;
          pvp_total: number;
          tiquetes: number | null;
          recobro: number | null;
          ninos_total: number | null;
          recobro_aliado_original: number | null;
          base_comision: number | null;
          pct_comision: number | null;
          comision_ordinaria: number | null;
          participacion_recobro: number | null;
          descuento_total: number | null;
          neto_total: number | null;
          costo_total: number | null;
          margen: number | null;
          piso: number | null;
          solo_tiquetes: boolean | null;
          autorizado_por: string | null;
          autorizado_rol: string | null;
          autorizado_en: string | null;
          creado_por_id: string | null;
          creado_en: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      cotizacion_neto_componentes: {
        Row: {
          cotizacion_id: number;
          orden: number;
          servicio_id: number | null;
          tipo_servicio: string;
          pvp: number;
          descuento: number;
          neto: number;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      // ── Condiciones de pago por componente (migración 164) ──────────────
      cotizacion_condiciones: {
        Row: {
          id: number;
          cotizacion_id: number;
          orden: number;
          tipo_componente: string; // 'hotel' | 'vuelo_bloqueo' | 'aereo_empaquetado' | 'servicio' | 'programa' | 'paquete'
          referencia_externa: string | null;
          paquete_id: number | null;
          programa_id: number | null;
          hotel_temporada_id: number | null;
          valor_componente: number;
          condicion_pago_tipo: string; // 'sin_condicion' | 'normal' | 'pago_total' | 'anticipo_saldo'
          condicion_pago_pct_aplicable: number | null;
          condicion_pago_dias_saldo: number | null;
          condicion_pago_fecha_limite: string | null;
          monto_exigido: number;
          restriccion_comercial: string; // 'normal' | 'promocional_no_reembolsable_no_endosable' | 'no_reembolsable_no_endosable'
          congelado: boolean;
          created_at: string | null;
        };
        Insert: {
          id?: number;
          cotizacion_id: number;
          orden: number;
          tipo_componente: string;
          referencia_externa?: string | null;
          paquete_id?: number | null;
          programa_id?: number | null;
          hotel_temporada_id?: number | null;
          valor_componente: number;
          condicion_pago_tipo: string;
          condicion_pago_pct_aplicable?: number | null;
          condicion_pago_dias_saldo?: number | null;
          condicion_pago_fecha_limite?: string | null;
          monto_exigido: number;
          restriccion_comercial: string;
          congelado?: boolean;
          created_at?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["cotizacion_condiciones"]["Insert"]>;
        Relationships: [];
      };
      cotizacion_pagos_previos: {
        Row: {
          id: number;
          cotizacion_id: number;
          tenant: string;
          monto_cop: number;
          monto_moneda: number;
          moneda: string;
          trm: number | null;
          forma_pago: string;
          referencia: string | null;
          fecha_pago: string | null;
          registrado_por_id: string;
          registrado_por_email: string | null;
          estado: string; // 'activo' | 'aplicado' | 'anulado'
          abono_id: number | null;
          idempotency_key: string | null;
          huella_solicitud: string | null;
          motivo_anulacion: string | null;
          created_at: string | null;
        };
        Insert: {
          id?: number;
          cotizacion_id: number;
          tenant?: string;
          monto_cop: number;
          monto_moneda: number;
          moneda?: string;
          trm?: number | null;
          forma_pago: string;
          referencia?: string | null;
          fecha_pago?: string | null;
          registrado_por_id: string;
          registrado_por_email?: string | null;
          estado?: string;
          abono_id?: number | null;
          idempotency_key?: string | null;
          huella_solicitud?: string | null;
          motivo_anulacion?: string | null;
          created_at?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["cotizacion_pagos_previos"]["Insert"]>;
        Relationships: [];
      };
      // Copia congelada de `cotizacion_condiciones` sobre el CONTRATO convertido
      // (migración 164). La escribe el RPC `convertir_cotizacion_a_contrato` al
      // convertir; guarda la moneda/TRM congeladas del snapshot.
      contrato_condiciones: {
        Row: {
          id: number;
          numero_contrato: string;
          tipo_componente: string; // 'hotel' | 'vuelo_bloqueo' | 'aereo_empaquetado' | 'servicio' | 'programa' | 'paquete'
          referencia_externa: string | null;
          orden: number;
          valor_componente: number;
          condicion_pago_tipo: string; // 'sin_condicion' | 'normal' | 'pago_total' | 'anticipo_saldo'
          condicion_pago_pct_aplicable: number | null;
          condicion_pago_dias_saldo: number | null;
          condicion_pago_fecha_limite: string | null;
          monto_exigido: number;
          restriccion_comercial: string; // 'normal' | 'promocional_no_reembolsable_no_endosable' | 'no_reembolsable_no_endosable'
          moneda: string | null;
          trm: number | null;
          creado_en: string;
        };
        Insert: {
          id?: number;
          numero_contrato: string;
          tipo_componente: string;
          referencia_externa?: string | null;
          orden?: number;
          valor_componente?: number;
          condicion_pago_tipo?: string;
          condicion_pago_pct_aplicable?: number | null;
          condicion_pago_dias_saldo?: number | null;
          condicion_pago_fecha_limite?: string | null;
          monto_exigido?: number;
          restriccion_comercial?: string;
          moneda?: string | null;
          trm?: number | null;
          creado_en?: string;
        };
        Update: Partial<Database["public"]["Tables"]["contrato_condiciones"]["Insert"]>;
        Relationships: [];
      };
      // Log de excepciones a restricciones de condiciones sobre un contrato
      // convertido (migración 164): quién, qué tabla/acción y POR QUÉ (motivo
      // obligatorio). Solo-append (candado en BD, Commit 6): ninguna fila se
      // edita ni se borra. Solo la escribe el RPC `registrar_override_restriccion`
      // (solo superadmin); `contrato_condicion_id`/`restriccion_afectada` dan
      // el alcance explícito cuando el override es sobre una condición de pago
      // puntual del contrato (el resto de columnas quedan para el uso general
      // de la tabla: otras acciones restringidas fuera de este commit).
      restriccion_overrides: {
        Row: {
          id: number;
          numero_contrato: string;
          tabla_afectada: string;
          accion: string;
          contrato_condicion_id: number | null;
          restriccion_afectada: string | null;
          motivo: string;
          usuario_id: string;
          usuario_email: string | null;
          creado_en: string;
        };
        Insert: {
          id?: number;
          numero_contrato: string;
          tabla_afectada: string;
          accion: string;
          contrato_condicion_id?: number | null;
          restriccion_afectada?: string | null;
          motivo: string;
          usuario_id: string;
          usuario_email?: string | null;
          creado_en?: string;
        };
        Update: Partial<Database["public"]["Tables"]["restriccion_overrides"]["Insert"]>;
        Relationships: [];
      };
      hotel_fotos: {
        Row: {
          id: number;
          hotel_id: number;
          path: string;
          url: string;
          orden: number;
          es_portada: boolean;
          created_at: string;
        };
        Insert: {
          id?: number;
          hotel_id: number;
          path: string;
          url: string;
          orden?: number;
          es_portada?: boolean;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["hotel_fotos"]["Insert"]>;
        Relationships: [];
      };
      config_solicitudes: {
        Row: {
          id: number;
          whatsapp: string | null;
          emails: string | null;
          mensaje_extra: string | null;
          updated_at: string;
        };
        Insert: {
          id?: number;
          whatsapp?: string | null;
          emails?: string | null;
          mensaje_extra?: string | null;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["config_solicitudes"]["Insert"]>;
        Relationships: [];
      };
      config_sitio: {
        Row: {
          id: number;
          video_fondo_url: string | null;
          link_pago: string | null;
          updated_at: string;
        };
        Insert: {
          id?: number;
          video_fondo_url?: string | null;
          link_pago?: string | null;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["config_sitio"]["Insert"]>;
        Relationships: [];
      };
      b2b_solicitudes: {
        Row: {
          id: number; tipo: string; nombre: string; nit: string | null; contacto: string | null;
          email: string; telefono: string | null; ciudad: string | null; notas: string | null;
          acepta_notificaciones: boolean; estado: string; usuario_id: string | null;
          revisado_por: string | null; revisado_at: string | null; created_at: string;
          // Migración 143: documento del aliado + ficha del catálogo sugerida
          // por coincidencia de ese documento (la confirma quien aprueba).
          tipo_documento: string | null; aliado_sugerido_id: number | null;
        };
        Insert: {
          id?: number; tipo?: string; nombre: string; nit?: string | null; contacto?: string | null;
          email: string; telefono?: string | null; ciudad?: string | null; notas?: string | null;
          acepta_notificaciones?: boolean; estado?: string; usuario_id?: string | null;
          revisado_por?: string | null; revisado_at?: string | null; created_at?: string;
          tipo_documento?: string | null; aliado_sugerido_id?: number | null;
        };
        Update: Partial<Database["public"]["Tables"]["b2b_solicitudes"]["Insert"]>;
        Relationships: [];
      };
      permisos_rol: {
        Row: { rol: string; modulo: string; consultar: boolean; modificar: boolean; eliminar: boolean };
        Insert: { rol: string; modulo: string; consultar?: boolean; modificar?: boolean; eliminar?: boolean };
        Update: Partial<Database["public"]["Tables"]["permisos_rol"]["Insert"]>;
        Relationships: [];
      };
      permisos_usuario: {
        Row: { usuario_id: string; modulo: string; consultar: boolean; modificar: boolean; eliminar: boolean };
        Insert: { usuario_id: string; modulo: string; consultar?: boolean; modificar?: boolean; eliminar?: boolean };
        Update: Partial<Database["public"]["Tables"]["permisos_usuario"]["Insert"]>;
        Relationships: [];
      };
      vouchers: {
        Row: {
          id: number;
          numero_contrato: string;
          tipo: string;
          proveedor: string | null;
          contenido: Json;
          share_token: string;
          created_at: string;
        };
        Insert: {
          id?: number;
          numero_contrato: string;
          tipo?: string;
          proveedor?: string | null;
          contenido: Json;
          share_token?: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["vouchers"]["Insert"]>;
        Relationships: [];
      };
      config_cobros: {
        Row: { tipo_paquete: string; pct_abono: number; updated_at: string };
        Insert: { tipo_paquete: string; pct_abono?: number; updated_at?: string };
        Update: Partial<Database["public"]["Tables"]["config_cobros"]["Insert"]>;
        Relationships: [];
      };
      cuotas: {
        Row: { id: number; numero_contrato: string; orden: number; tipo: string; fecha_limite: string; monto: number; created_at: string };
        Insert: { id?: number; numero_contrato: string; orden: number; tipo: string; fecha_limite: string; monto: number; created_at?: string };
        Update: Partial<Database["public"]["Tables"]["cuotas"]["Insert"]>;
        Relationships: [];
      };
      config_notificaciones: {
        Row: { id: number; remitente: string; destinatarios: string | null; dias_anticipacion: number; alerta_cxp: boolean; alerta_cuotas: boolean; alerta_bloqueos: boolean; activo: boolean; updated_at: string };
        Insert: { id?: number; remitente?: string; destinatarios?: string | null; dias_anticipacion?: number; alerta_cxp?: boolean; alerta_cuotas?: boolean; alerta_bloqueos?: boolean; activo?: boolean; updated_at?: string };
        Update: Partial<Database["public"]["Tables"]["config_notificaciones"]["Insert"]>;
        Relationships: [];
      };
      hotel_blackouts: {
        Row: { id: number; hotel_id: number; fecha_inicio: string; fecha_fin: string; total: boolean; acomodaciones: string[] | null; categorias: string[] | null; motivo: string | null; created_at: string };
        Insert: { id?: number; hotel_id: number; fecha_inicio: string; fecha_fin: string; total?: boolean; acomodaciones?: string[] | null; categorias?: string[] | null; motivo?: string | null; created_at?: string };
        Update: Partial<Database["public"]["Tables"]["hotel_blackouts"]["Insert"]>;
        Relationships: [];
      };
      hotel_reglas_descuento: {
        // 301: autorizada=false / propuesta = cambio RETENIDO (crea combinaciones sin configurar); el motor solo lee autorizada.
        Row: { id: number; hotel_id: number; tipo: "ebb" | "long_stay"; umbral: number; pct: number; activa: boolean; created_at: string; autorizada: boolean; propuesta: Json | null };
        Insert: { id?: number; hotel_id: number; tipo: "ebb" | "long_stay"; umbral: number; pct: number; activa?: boolean; created_at?: string; autorizada?: boolean; propuesta?: Json | null };
        Update: Partial<Database["public"]["Tables"]["hotel_reglas_descuento"]["Insert"]>;
        Relationships: [];
      };
      web_paquetes: {
        Row: { id: number; titulo: string; region: string | null; destino: string | null; duracion: string | null; personas: string | null; precio_desde: string | null; descripcion: string | null; descripcion_larga: string | null; incluye: string[]; no_incluye: string[]; imagen_url: string | null; galeria: string[]; destacado: boolean; cta_url: string | null; orden: number; activo: boolean; created_at: string; updated_at: string };
        Insert: { id?: number; titulo: string; region?: string | null; destino?: string | null; duracion?: string | null; personas?: string | null; precio_desde?: string | null; descripcion?: string | null; descripcion_larga?: string | null; incluye?: string[]; no_incluye?: string[]; imagen_url?: string | null; galeria?: string[]; destacado?: boolean; cta_url?: string | null; orden?: number; activo?: boolean; created_at?: string; updated_at?: string };
        Update: Partial<Database["public"]["Tables"]["web_paquetes"]["Insert"]>;
        Relationships: [];
      };
      web_destinos: {
        Row: { id: number; nombre: string; region: string | null; imagen_url: string | null; tips: string[]; orden: number; activo: boolean; created_at: string; updated_at: string };
        Insert: { id?: number; nombre: string; region?: string | null; imagen_url?: string | null; tips?: string[]; orden?: number; activo?: boolean; created_at?: string; updated_at?: string };
        Update: Partial<Database["public"]["Tables"]["web_destinos"]["Insert"]>;
        Relationships: [];
      };
      web_testimonios: {
        Row: { id: number; nombre: string; ubicacion: string | null; rating: number; comentario: string; imagen_url: string | null; orden: number; activo: boolean; created_at: string; updated_at: string };
        Insert: { id?: number; nombre: string; ubicacion?: string | null; rating?: number; comentario: string; imagen_url?: string | null; orden?: number; activo?: boolean; created_at?: string; updated_at?: string };
        Update: Partial<Database["public"]["Tables"]["web_testimonios"]["Insert"]>;
        Relationships: [];
      };
      web_blog: {
        Row: { id: number; titulo: string; slug: string | null; categoria: string | null; fecha: string | null; resumen: string | null; contenido: string | null; imagen_url: string | null; orden: number; activo: boolean; created_at: string; updated_at: string };
        Insert: { id?: number; titulo: string; slug?: string | null; categoria?: string | null; fecha?: string | null; resumen?: string | null; contenido?: string | null; imagen_url?: string | null; orden?: number; activo?: boolean; created_at?: string; updated_at?: string };
        Update: Partial<Database["public"]["Tables"]["web_blog"]["Insert"]>;
        Relationships: [];
      };
      web_config: {
        Row: { id: number; hero_titulo: string | null; hero_subtitulo: string | null; hero_imagen_url: string | null; hero_cta_texto: string | null; hero_cta_url: string | null; nosotros_titulo: string | null; nosotros_texto: string | null; nosotros_imagen_url: string | null; contacto_email: string | null; contacto_telefono: string | null; whatsapp_numero: string | null; whatsapp_mensaje: string | null; direccion: string | null; instagram_url: string | null; facebook_url: string | null; tiktok_url: string | null; extra: Json; updated_at: string };
        Insert: { id?: number; hero_titulo?: string | null; hero_subtitulo?: string | null; hero_imagen_url?: string | null; hero_cta_texto?: string | null; hero_cta_url?: string | null; nosotros_titulo?: string | null; nosotros_texto?: string | null; nosotros_imagen_url?: string | null; contacto_email?: string | null; contacto_telefono?: string | null; whatsapp_numero?: string | null; whatsapp_mensaje?: string | null; direccion?: string | null; instagram_url?: string | null; facebook_url?: string | null; tiktok_url?: string | null; extra?: Json; updated_at?: string };
        Update: Partial<Database["public"]["Tables"]["web_config"]["Insert"]>;
        Relationships: [];
      };
      web_paginas: {
        Row: { id: number; parent_id: number | null; slug: string; titulo: string; etiqueta_menu: string | null; tipo: string; es_grupo_menu: boolean; en_menu: boolean; orden: number; seo_titulo: string | null; seo_descripcion: string | null; imagen_portada: string | null; activo: boolean; created_at: string; updated_at: string };
        Insert: { id?: number; parent_id?: number | null; slug: string; titulo: string; etiqueta_menu?: string | null; tipo?: string; es_grupo_menu?: boolean; en_menu?: boolean; orden?: number; seo_titulo?: string | null; seo_descripcion?: string | null; imagen_portada?: string | null; activo?: boolean; created_at?: string; updated_at?: string };
        Update: Partial<Database["public"]["Tables"]["web_paginas"]["Insert"]>;
        Relationships: [];
      };
      web_secciones: {
        Row: { id: number; pagina_id: number; tipo: string; orden: number; datos: Json; visible: boolean; created_at: string; updated_at: string };
        Insert: { id?: number; pagina_id: number; tipo: string; orden?: number; datos?: Json; visible?: boolean; created_at?: string; updated_at?: string };
        Update: Partial<Database["public"]["Tables"]["web_secciones"]["Insert"]>;
        Relationships: [];
      };
      // Migración 219 (#42): puesto (titular/pasajero) de una cotización. Sin GRANT a
      // anon/authenticated: solo lo lee una página de servidor con service-role (aviso de
      // personas pendientes y versión del titular). Se escribe SOLO por las fachadas de la 219.
      cotizacion_participantes: {
        Row: {
          id: string;
          cotizacion_id: number;
          tenant: string;
          rol: "titular" | "pasajero";
          orden: number | null;
          persona_id: string;
          captura_id: string;
          activo: boolean;
          retirado_en: string | null;
          retirado_por: string | null;
          version: number;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: {
      // Migración 144: `ventas` SIN columnas financieras. Es la única puerta
      // que tiene el rol `venta` a los contratos — a la tabla base ya no
      // entra, justamente para que no pueda pedir los costos por la API.
      ventas_basica: {
        Row: Omit<
          Database["public"]["Tables"]["ventas"]["Row"],
          "costo_hotel" | "costo_aereo" | "costo_receptivo" | "costo_asistencia" | "otros_costos"
          | "impuesto" | "comision_b2b" | "comision_estado" | "modo_compra" | "reserva_token"
          | "recobro_total" | "recobro_empresa" | "recobro_aliado" | "trm_contrato" | "b2b_usuario_id"
          // Migración 147: fuera por sensibles. `observaciones` no vuelve.
          | "observaciones" | "cliente_tipo_documento" | "titular_tipo_documento"
          // Enmascaradas por contrato propio/ajeno (147 y 148): siguen en la
          // vista pero llegan en null — o con el documento recortado — cuando
          // el contrato no es del asesor. De ahí el `| null` de abajo.
          | "share_token" | "cliente_documento" | "cliente_direccion" | "asesor_firma_cc"
        > & {
          share_token: string | null;
          // Migración 148: documento completo solo para el contrato propio;
          // para el de un colega llegan los últimos 4 dígitos ("••••1234").
          cliente_documento: string | null;
          cliente_direccion: string | null;
          asesor_firma_cc: string | null;
        };
        Relationships: [];
      };
      // Migración 148: total pagado por contrato, sin una sola columna del
      // abono en sí. Es lo que la ficha del contrato usa para el saldo cuando
      // el asesor está consultando el contrato de un colega: al ser una vista
      // agregada, no existe columna `forma_pago`/`referencia`/`comprobante`
      // que pedir — la restricción es estructural, no una lista que mantener.
      // Exactamente dos columnas: si alguien agrega una tercera a la vista, el
      // tipo deja de cuadrar y hay que venir a tocar esto a propósito.
      abonos_resumen: {
        Row: { numero_contrato: string; total_pagado: number };
        Relationships: [];
      };
      // Migración 224: `empaquetados` SIN columnas de costo. Es la única puerta
      // de lectura del rol `venta` a los empaquetados — a la tabla base ya no
      // entra, para que no pueda pedir los netos por la API. Los roles
      // financieros y control_vuelo siguen leyendo la tabla base. `Omit<>`: el
      // tipo impide pedir una columna de costo a esta vista (el build falla).
      empaquetados_basica: {
        Row: Omit<
          Database["public"]["Tables"]["empaquetados"]["Row"],
          "tarifa_proveedor" | "fee_infante" | "tarifa_para_empaquetar" | "estado_pago" | "notas"
        >;
        Relationships: [];
      };
      // Migración 182 (Fase 2 de snapshots atómicos): mismas columnas que
      // tarifario_resultado, filtradas por
      // armado_paquetes.tarifario_snapshot_publicable = true — el join de
      // autorización ocurre DENTRO de la vista (sin security_invoker), nunca
      // como una consulta separada. Todo lector que sirva el tarifario en
      // vivo (público, búsqueda, cotización, reserva) debe usar esta vista en
      // vez de tarifario_resultado directo.
      tarifario_resultado_publicable: {
        Row: Database["public"]["Tables"]["tarifario_resultado"]["Row"];
        Relationships: [];
      };
      // Migración 162: resumen agregado de `tarifario_resultado_publicable`
      // (una fila por combinación módulo/paquete/bloqueo/hotel/servicio,
      // magnitud cercana a hoteles/salidas, no a tarifas) — carga inicial
      // liviana del tarifario en dos niveles. Ver lib/tarifario/resumen.ts.
      // Desde la migración 182, hereda el bloqueo de snapshots no
      // publicables a través de su fuente (ver tarifario_resultado_publicable).
      tarifario_resumen: {
        Row: {
          modulo: Database["public"]["Enums"]["tarifario_modulo"];
          paquete_id: number;
          paquete_nombre: string | null;
          paquete_activo: boolean;
          bloqueo_id: number | null;
          bloqueo_label: string | null;
          empaquetado_id: number | null;
          salida_id: number | null;
          hotel_id: number | null;
          hotel_nombre: string | null;
          servicio_id: number | null;
          servicio_nombre: string | null;
          destino_id: number | null;
          destino_nombre: string | null;
          categoria: string | null;
          regimen: string | null;
          fecha_ida: string | null;
          fecha_regreso: string | null;
          noches: number | null;
          moneda: string;
          precio_sencilla: number | null;
          precio_doble: number | null;
          precio_triple: number | null;
          precio_multiple: number | null;
          precio_nino: number | null;
          precio_nino2: number | null;
          precio_infante: number | null;
          desde_adulto: number | null;
          desde_general: number | null;
          descripcion: string | null;
          recargo_individual: number | null;
          tipo_tarifa: string | null;
          // Migración 302: entrada del «desde» DOBLE de la combinación (porción con grupos).
          desde_entrada_doble: string | null;
        };
        Relationships: [];
      };
      // Migración 148: `contrato_vuelos` SIN el record/PNR ajeno. El rol
      // `venta` ya no lee la tabla base — con el record se puede modificar o
      // anular la reserva en el sitio de la aerolínea.
      contrato_vuelos_basica: {
        Row: Database["public"]["Tables"]["contrato_vuelos"]["Row"];
        Relationships: [];
      };
      cupos_por_bloqueo: {
        Row: {
          id: number | null;
          record: string | null;
          ruta: string | null;
          fecha_ida: string | null;
          cupos_total: number | null;
          cupos_disponibles: number | null;
          cupos_ocupados: number | null;
          cupos_devueltos: number | null;
        };
        Relationships: [];
      };
      // Migración 156 (editada, revisión posterior — hallazgo 2): inventario
      // aéreo "por sistema" mínimo para el módulo Vuelos — solo lo que un
      // contrato dinámico/empaquetado tiene de vuelo, nunca cliente/precio/
      // costo/comisión. Único camino de lectura de `ventas` para `control_vuelo`.
      // Migración 157: `aerolinea` pasa a venir de contrato_vuelos primero
      // (ventas.aerolinea solo como respaldo histórico); se agregan
      // estado_emision (contrato_vuelo_control) y estado_pago/conteos
      // derivados de las CxP aéreas reales (nunca un valor monetario).
      ventas_vuelo_sistema: {
        Row: {
          numero_contrato: string;
          tenant: string;
          tipo_paquete: string | null;
          aerolinea: string | null;
          fecha_salida: string | null;
          fecha_regreso: string | null;
          empaquetado_ref_id: number | null;
          origen: "dinamico" | "empaquetado";
          // Detalle aéreo mínimo desde contrato_vuelos (ronda siguiente,
          // hallazgo 1 "CONECTAR CONTRATO_VUELOS CON LA LISTA") — NULL para
          // contratos sin contrato_vuelos (todo el histórico dinámico
          // anterior a esta migración).
          record: string | null;
          origen_codigo: string | null;
          destino_codigo: string | null;
          ruta: string | null;
          vuelo_ida: string | null;
          vuelo_regreso: string | null;
          hora_salida_ida: string | null;
          hora_llegada_ida: string | null;
          hora_salida_reg: string | null;
          hora_llegada_reg: string | null;
          vuelo_fecha_ida: string | null;
          vuelo_fecha_regreso: string | null;
          // Migración 157.
          estado_emision: string | null;
          estado_pago: string | null;
          cxp_aereas_total: number | null;
          cxp_aereas_pagadas: number | null;
          // Migración 285 (#75): identidad del contrato, de la misma fila de la vista.
          contrato_uid: string | null;
        };
        Relationships: [];
      };
      // Migración 157: TODOS los tramos de contrato_vuelos de un contrato
      // (a diferencia de ventas_vuelo_sistema, que solo trae el tramo
      // ida/regreso "principal") — fuente del editor operativo de vuelos.
      contrato_vuelos_editor: {
        Row: {
          id: number;
          numero_contrato: string;
          // Migración 285 (#75): identidad del contrato, en la misma sentencia que los tramos.
          contrato_uid: string | null;
          aerolinea: string | null;
          record: string | null;
          direccion: string | null;
          origen_codigo: string | null;
          origen_ciudad: string | null;
          destino_codigo: string | null;
          destino_ciudad: string | null;
          numero_vuelo: string | null;
          fecha_salida: string | null;
          hora_salida: string | null;
          hora_llegada: string | null;
          servicios: string | null;
          orden: number;
        };
        Relationships: [];
      };
    };
    Functions: {
      // Migración 309 (#106): lista paginada de Gestión de contratos (solo superadmin; devuelve jsonb validado en lib/gestionContratos/tipos.ts).
      fn_gestion_contratos: {
        Args: { p_filtros?: Record<string, string>; p_orden?: string; p_limite?: number; p_desplazamiento?: number };
        Returns: unknown;
      };
      // Migración 309 (#106): acuse operativo MANUAL (voucher entregado / factura enviada), solo superadmin.
      registrar_seguimiento_contrato: {
        Args: { p_numero: string; p_contrato_uid: string; p_tipo: string; p_accion: string; p_canal?: string | null; p_nota?: string | null };
        Returns: unknown;
      };
      // Migración 284 (#75): uid de los contratos que la pantalla ve (respeta puede_ver_contrato). Solo para sesión de usuario.
      contratos_identidades: {
        Args: { p_numeros: string[] };
        Returns: { numero_contrato: string; contrato_uid: string }[];
      };
      // Migración 284 (#75): uid de las sillas (de un bloqueo, o de todos si p_bloqueo es null) para roles operativos que no leen `ventas` (control_vuelo).
      sillas_identidades: {
        Args: { p_bloqueo?: number | null };
        Returns: { silla_id: number; numero_contrato: string; contrato_uid: string }[];
      };
      // Migración 288 (#75): escritor de la app sobre las CxP PREVISTAS de un contrato pendiente (solo service_role); {aplicado:false} si el contrato no está pendiente.
      // Migración 288 (#75, 1b): edición de servicios de un pendiente en UNA transacción (ítems + precio/resumen + previstas + CxP históricas). Solo service_role.
      pendiente_aplicar_servicios: {
        Args: {
          p_numero: string; p_items_borrar: number[]; p_items_nuevos: Json; p_ventas: Json;
          p_prev_eliminar: number[]; p_prev_actualizar: Json; p_prev_insertar: Json; p_cxp_eliminar: number[]; p_cxp_actualizar: Json;
        };
        Returns: Json;
      };
      // Migración 288 (#75, 1b): reintenta la confirmación por pago (abonos suficientes, contrato pendiente). Misma autorización que confirmar a mano.
      // Migración 288 (#75, 1b): paso final de una conversión de cotización (service_role): evalúa el mínimo con los pagos previos aplicados y confirma si corresponde.
      confirmar_tras_conversion: {
        Args: { p_numero: string; p_actor: string };
        Returns: Json;
      };
      // Migración 288 (#75, 1b): solo un booleano — ¿abonos suficientes con el contrato aún pendiente? (para avisar y ofrecer el reintento).
      // Migración 288 (#75, parte 3): ¿contrato NETO de aliado? (la vista básica no expone comision_estado). Solo booleano, solo contratos visibles.
      contrato_es_neto: {
        Args: { p_numero: string };
        Returns: boolean;
      };
      estado_confirmacion_pago: {
        Args: { p_numero: string };
        Returns: Json;
      };
      reintentar_confirmacion_pago: {
        Args: { p_numero: string };
        Returns: Json;
      };
      // Migración 307 (#53): mínimo de confirmación configurable (solo superadmin) y criterio único de «pagado completo» (service_role).
      fijar_minimo_confirmacion: {
        Args: { p_numero: string; p_tipo: string; p_valor?: number | null; p_moneda?: string | null; p_motivo?: string | null };
        Returns: Json;
      };
      contratos_pagados_completos: {
        Args: { p_numeros: string[] };
        Returns: string[];
      };
      contrato_pagado_completo: {
        Args: { p_numero: string };
        Returns: boolean;
      };
      prevista_cxp_aplicar: {
        Args: { p_numero: string; p_eliminar: number[]; p_actualizar: Json; p_insertar: Json };
        Returns: Json;
      };
      // Migración 285 (#75): precomprobación de solo lectura ANTES de subir un soporte (service_role).
      soporte_verificar_identidad: {
        Args: { p_numero: string };
        Returns: undefined;
      };
      soporte_registrar: {
        Args: { p_numero: string; p_actor: string; p_path: string; p_nombre: string; p_mime: string; p_size: number; p_sha: string };
        Returns: Json;
      };
      soporte_reemplazar: {
        Args: { p_id: number; p_actor: string; p_path: string; p_nombre: string; p_mime: string; p_size: number; p_sha: string };
        Returns: Json;
      };
      soporte_retirar: {
        Args: { p_id: number; p_actor: string; p_nota: string | null };
        Returns: Json;
      };
      // Migración 345 (S339-02): rechazo interno, corrección del aliado y estado del aviso por correo.
      soporte_rechazar: {
        Args: { p_id: number; p_actor: string; p_motivo: string };
        Returns: Json;
      };
      soporte_corregir: {
        Args: { p_id: number; p_actor: string; p_path: string; p_nombre: string; p_mime: string; p_size: number; p_sha: string };
        Returns: Json;
      };
      // Migración 354: `p_id` pasa a ser el id PROPIO del aviso (soporte_rechazo_aviso.id), no el id del soporte — sigue funcionando si el soporte ya se eliminó.
      soporte_rechazo_aviso_reclamar: {
        Args: { p_id: number };
        Returns: Json | null;
      };
      soporte_rechazo_aviso_cerrar: {
        Args: { p_id: number; p_estado: string; p_destinatarios: number; p_error: string | null };
        Returns: undefined;
      };
      // Migración 354: eliminar un soporte RECHAZADO (archivo + fila), en dos pasos (reservar en base → Storage, en la app → confirmar).
      soporte_eliminar_reclamar: {
        Args: { p_id: number; p_actor: string };
        Returns: Json;
      };
      soporte_eliminar_cerrar: {
        Args: { p_id: number; p_actor: string };
        Returns: undefined;
      };
      // Migración 354: registrar_abono_moneda (313) + vincular un soporte como evidencia aceptada, en UNA transacción.
      registrar_abono_con_soporte: {
        Args: {
          p_numero: string; p_tenant: string; p_actor: string; p_monto_cop: number; p_trm: number | null; p_forma: string | null;
          p_ref: string | null; p_fecha: string; p_confirmar: boolean; p_operacion: string | null; p_moneda_pago: string | null; p_soporte_id: number;
        };
        Returns: Json;
      };
      avisos_reclamar: {
        Args: { p_usuario: string; p_limite?: number };
        Returns: { id: number; tipo: string; numero_contrato: string; creado_en: string }[];
      };
      avisos_marcar_leidos: {
        Args: { p_usuario: string; p_ids?: number[] | null };
        Returns: number;
      };
      cargar_neta_solicitud: {
        Args: { p_cotizacion: number; p_item_ref: string; p_neta: number; p_moneda: string; p_pct_mk: number; p_precio_venta: number; p_detalle: Json; p_vigencia: string | null;
          p_modo: string; p_adultos: number; p_ninos: number; p_infantes: number; p_neta_adulto: number; p_neta_nino: number; p_neta_infante: number };
        Returns: Json;
      };
      guardar_proveedor: {
        Args: { p_proveedor: Json; p_id?: number | null };
        Returns: number;
      };
      // Migración 202 (CRM leads). Las escrituras de negocio NO van por
      // INSERT/UPDATE sueltos: cada RPC hace el cambio y su bitácora en la misma
      // transacción y falla si su UPDATE afecta cero filas. `crm_lead_tomar`
      // lleva la carrera entre dos asesores por el bloqueo de fila
      // (`where responsable_id is null`). Son SECURITY DEFINER y validan al
      // actor por su cuenta (`authenticated` solo lee las tablas). `crear` y
      // `actualizar` devuelven `{ id, coincidencias }`: teléfono/correo/número
      // con otro tipo compartidos, como aviso que no bloquea. Solo bloquea el
      // mismo tenant + tipo + número (`crm_lead_duplicado:<id>`). Los helpers
      // (`crm_lead_duplicado_id`, `crm_lead_coincidencias`, …) son internos.
      crm_lead_crear: {
        Args: { p_datos: Json };
        Returns: Json;
      };
      crm_lead_actualizar: {
        Args: { p_lead: number; p_datos: Json };
        Returns: Json;
      };
      crm_lead_tomar: {
        Args: { p_lead: number };
        Returns: Json;
      };
      crm_lead_cambiar_etapa: {
        Args: { p_lead: number; p_etapa: string };
        Returns: Json;
      };
      crm_lead_registrar_actividad: {
        Args: { p_lead: number; p_tipo: string; p_cuerpo: string; p_proxima_accion_at: string | null };
        Returns: Json;
      };
      // Migración 193: aprobación/rechazo atómicos del registro B2B.
      aprobar_solicitud_b2b: {
        Args: { p_id: number; p_modo?: "sugerido" | "ficha" | "nueva" | "ninguno"; p_aliado_id?: number | null };
        Returns: Json;
      };
      rechazar_solicitud_b2b: {
        Args: { p_id: number };
        Returns: undefined;
      };
      // Migración 142. La misma función que usan las policies para decidir si
      // un contrato es del asesor que pregunta. Es SECURITY DEFINER y devuelve
      // solo un booleano sobre uno mismo, así que se puede llamar por RPC sin
      // exponer nada: la pantalla del contrato la usa para decidir si va en
      // modo solo lectura, en vez de reimplementar la regla en TypeScript.
      soy_asesor_del_contrato: {
        Args: { num: string };
        Returns: boolean;
      };
      mi_rol: {
        Args: Record<PropertyKey, never>;
        Returns: Database["public"]["Enums"]["rol_usuario"];
      };
      // Migración 237 (frontera D8/D9 de catálogos globales). `puede_escribir_
      // catalogo_global` la usan las policies restrictivas y lo puede consultar
      // la sesión; `iniciar_/cambiar_contexto_agencia` son SOLO service_role
      // (la sesión la deriva el servidor del JWT verificado, nunca el cliente).
      puede_escribir_catalogo_global: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      agencia_activa_sesion: {
        Args: Record<PropertyKey, never>;
        Returns: string | null;
      };
      iniciar_contexto_agencia: {
        Args: { p_session: string; p_tenant: string; p_ventana?: string };
        Returns: undefined;
      };
      cambiar_contexto_agencia: {
        Args: { p_session: string; p_tenant: string };
        Returns: undefined;
      };
      fn_fusionar_destino: {
        Args: { p_origen: number; p_destino: number };
        Returns: undefined;
      };
      // Migración 212: reemplazo ATÓMICO de la ruta de un programa (delete + insert
      // en una transacción, serializado por programa). Devuelve las ciudades insertadas.
      reemplazar_ruta_programa: {
        Args: { p_programa_id: number; p_ciudades: Json };
        Returns: number;
      };
      // Migración 179 (PROPUESTA — no aplicada todavía). Reemplazo
      // TRANSACCIONAL de las tarifas de `tarifa_hotel` generadas por la
      // calculadora de un hotel (delete + insert en una sola función de
      // Postgres — ante cualquier fallo, todo se revierte y las filas
      // anteriores quedan exactamente iguales, ids incluidos). SECURITY
      // DEFINER con candado de rol propio (mismo set que la policy RLS de
      // `tarifa_hotel`). `p_regimenes: null` = modo "reemplazar" (borra todo
      // el hotel); con valores = modo "agregar" (borra solo esos regímenes).
      reemplazar_tarifas_hotel_calculadora: {
        Args: { p_hotel_id: number; p_regimenes: string[] | null; p_filas: Json };
        Returns: Json;
      };
      // Migración 203 (PROPUESTA). Reemplazo transaccional ACOTADO: "agregar"
      // solo reemplaza las claves (categoría, régimen, temporada) del lote;
      // `p_reemplazar_todo` borra las vigentes y conserva las vigencias con
      // compra cerrada. Rechaza filas de vigencias vencidas, promos escritas a
      // mano (salvo sustituir) y cualquier cambio respecto de `p_previas` (foto
      // de la vista previa), comprobado con el hotel bloqueado.
      generar_tarifas_hotel_calculadora: {
        Args: { p_hotel_id: number; p_filas: Json; p_previas: Json; p_reemplazar_todo?: boolean; p_motivo?: string | null };
        Returns: Json;
      };
      // Migración 295 (#43/#60 incremento 3, PROPUESTA — no aplicada). Editor de grupos de días
      // (preparación inactiva): leer, guardar grupos, guardar propuesta y borrar grupo. Las escrituras
      // comparan la huella y rechazan con SQLSTATE PT409 si la configuración cambió.
      grupos_dias_config: { Args: { p_temporada_id: number }; Returns: Json };
      grupos_dias_guardar: { Args: { p_temporada_id: number; p_huella: string; p_grupos: Json }; Returns: Json };
      grupos_dias_guardar_propuesta: {
        Args: { p_temporada_id: number; p_huella: string; p_modo: string; p_grupo_id: string | null; p_filas: Json };
        Returns: Json;
      };
      grupos_dias_borrar: { Args: { p_grupo_id: string; p_huella: string }; Returns: Json };
      // Migración 297 (PROPUESTA): lectura de la 295 + bases por grupo; borrado que exige las versiones revisadas.
      grupos_dias_config_bases: { Args: { p_temporada_id: number }; Returns: Json };
      grupos_dias_borrar_con_bases: { Args: { p_grupo_id: string; p_huella: string; p_bases: Json }; Returns: Json };
      // Migración 299 (PROVISIONAL): venta por grupos — alcance (lectura), aplicar, descartar borrador, volver a «todos los días».
      grupos_dias_alcance: { Args: { p_temporada_id: number }; Returns: Json };
      grupos_dias_activar: { Args: { p_temporada_id: number; p_huella: string; p_habilitaciones: Json }; Returns: Json };
      // Migración 300 (PROPUESTA). p_base_id NULL + p_reglas [] = desvincular.
      promocion_guardar_reglas: { Args: { p_promocion_id: number; p_base_id: number; p_reglas: Json; p_previas: Json; p_sigue_base?: boolean; p_nino_gratis?: boolean; p_nino_edad_min?: number | null; p_nino_edad_max?: number | null }; Returns: Json };
      // Migración 301 (PROVISIONAL): combinación con EBB / Long Stay y reglas con retención.
      promocion_guardar_combinacion: { Args: { p_promocion_id: number; p_combinacion: Json; p_cambios?: Json | null }; Returns: Json };
      regla_descuento_guardar: { Args: { p_hotel: number; p_id: number | null; p_tipo: string; p_umbral: number; p_pct: number; p_activa: boolean }; Returns: Json };
      regla_descuento_aplicar: { Args: { p_id: number }; Returns: Json };
      regla_descuento_descartar: { Args: { p_id: number }; Returns: undefined };
      promociones_combinacion_estado: { Args: { p_hotel: number }; Returns: Json };
      promocion_cambio_proponer: { Args: { p_promocion_id: number; p_cambios: Json }; Returns: Json };
      promocion_cambio_activar: { Args: { p_promocion_id: number; p_combinacion?: Json | null }; Returns: Json };
      promocion_cambio_descartar: { Args: { p_promocion_id: number }; Returns: undefined };
      grupos_dias_descartar: { Args: { p_temporada_id: number; p_huella: string }; Returns: Json };
      grupos_dias_volver_todos: { Args: { p_temporada_id: number; p_huella: string; p_elecciones: Json }; Returns: Json };
      // Migración 298 (PROPUESTA): como la de la 297 + parámetros de la fórmula propios del grupo (null = los del hotel).
      grupos_dias_guardar_calculadora_grupo: {
        Args: {
          p_temporada_id: number; p_huella: string; p_grupo_id: string; p_tipo: string;
          p_calc_version: number; p_bases_version: number | null; p_bases: Json; p_generales: Json | null; p_filas: Json;
        };
        Returns: Json;
      };
      // Migración 297 (PROPUESTA): propuesta del grupo + bases de la calculadora, atómico.
      grupos_dias_guardar_calculadora: {
        Args: {
          p_temporada_id: number; p_huella: string; p_grupo_id: string; p_tipo: string;
          p_calc_version: number; p_bases_version: number | null; p_bases: Json; p_filas: Json;
        };
        Returns: Json;
      };
      // Migración 203 (PROPUESTA). Historial paginado por cursor y búsqueda en
      // servidor; SECURITY INVOKER (RLS: solo roles internos).
      consultar_historial_tarifas: {
        Args: {
          p_hotel_id: number; p_busqueda?: string | null;
          p_cursor_registrado?: string | null; p_cursor_id?: number | null; p_limite?: number;
        };
        Returns: Json;
      };
      // Migración 203 (PROPUESTA). SOLO LECTURA: versiones de `tarifa_hotel`
      // que conserva `auditoria` (antes de la 203), con la vigencia reconstruida.
      reconstruir_tarifas_desde_auditoria: {
        Args: { p_hotel_id?: number | null };
        Returns: {
          auditoria_id: number; registrado_en: string; operacion: string; hotel_id: number; tarifa_id: number;
          autor_email: string | null; datos: Json; vigencia: Json; vigencia_fuente: string;
          existe_fila_actual: boolean; capturado_por_historial: boolean; ya_incorporado: boolean;
        }[];
      };
      // Migración 181. Publicación atómica del tarifario — paso 1: pide un
      // número de generación nuevo y devuelve, en la misma fila, la revisión
      // de fuente VIGENTE (armado_paquetes.tarifario_revision_fuente) en ese
      // instante. El caller debe capturar AMBOS valores ANTES de calcular
      // `filas` — se vuelven a pasar tal cual a publicar_tarifario_resultado.
      // SECURITY INVOKER, sujeta a la policy de escritura de armado_paquetes.
      iniciar_generacion_tarifario: {
        Args: { p_paquete_id: number };
        Returns: { generacion: number; revision_capturada: number }[];
      };
      // Migración 220 (#67). Guarda en UNA transacción el destino comercial, el
      // check y la lista de alternativas de un paquete. SECURITY INVOKER, con
      // candado de rol interno. Las guardas de la base (triggers diferidos)
      // validan el estado final al confirmar: país comparable, alternativas
      // activas, y que ningún vuelo ya vinculado quede incompatible.
      guardar_destinos_aereos_67: {
        Args: { p_paquete_id: number; p_destino_id: number | null; p_activo: boolean; p_destinos: number[] };
        Returns: Json;
      };
      // Migración 181. Publicación atómica del tarifario — paso 2: reemplaza
      // (delete+insert) TODAS las filas de tarifario_resultado de un paquete
      // en una sola transacción, pero SOLO si p_generacion y
      // p_revision_capturada siguen coincidiendo con el estado actual de
      // armado_paquetes — de lo contrario devuelve `false` sin tocar
      // tarifario_resultado (una generación o revisión más nueva ya existe).
      // `p_filas` son las mismas columnas de tarifario_resultado.Insert menos
      // id/created_at (nunca se leen del payload) y menos paquete_id (siempre
      // se usa p_paquete_id). `p_moneda` ('COP'|'USD') es la moneda
      // AUTORITATIVA resuelta con las mismas lecturas que produjeron
      // `p_filas` — se persiste en armado_paquetes.moneda en la MISMA
      // transacción (auditoría de Fase 1, ronda 3: moneda es un dato
      // DERIVADO del cálculo, no una fuente independiente que se escriba
      // antes de capturar el token). SECURITY DEFINER con candado de rol
      // propio.
      publicar_tarifario_resultado: {
        Args: {
          p_paquete_id: number;
          p_generacion: number;
          p_revision_capturada: number;
          p_moneda: string;
          p_filas: Json;
        };
        Returns: boolean;
      };
      // Migración 227 (#63). Envuelve a publicar_tarifario_resultado (el vigente) y guarda, en la
      // misma transacción, la TRM/modo/fuentes de esa publicación. p_modo y p_trm deben coincidir
      // con los del paquete (candado de fila) y p_moneda debe ser COP.
      publicar_tarifario_resultado_63: {
        Args: {
          p_paquete_id: number;
          p_generacion: number;
          p_revision_capturada: number;
          p_moneda: string;
          p_filas: Json;
          p_modo: string;
          // Migración 233 (#93): NULL = ninguna fuente del paquete está en USD ("no requiere conversión").
          p_trm: number | null;
        };
        Returns: boolean;
      };
      // Migración 227 (#63, E/F/G). Solo service_role: las llama el servidor tras autorizar sesión/rol/tenant. La primera crea
      // la cotización y su oferta privada (snapshot con costos y proveedores) en UNA transacción; la segunda ACEPTA la oferta
      // (revalida bajo candado, reserva el número y congela el snapshot).
      crear_cotizacion_oferta_63: {
        Args: { p_usuario: string; p_tenant: string; p_cotizacion: Json; p_snapshot: Json; p_huella: string; p_huella_financiera: string; p_t0: Json };
        Returns: number;
      };
      aceptar_oferta_63: {
        Args: { p_cotizacion: number; p_tenant: string; p_usuario: string; p_huella: string; p_huella_financiera: string };
        /** {estado: 'preparada' | 'materializando' | 'completa', aceptacion_id, numero_contrato, fecha_negocio?, snapshot?, financiero?} */
        Returns: Json;
      };
      // Migración 181. Publicación atómica del tarifario — marca el intento
      // vigente (mismos p_generacion Y p_revision_capturada) como fallido con
      // un mensaje SANEADO (nunca el texto crudo de Postgres/Supabase); nunca
      // pisa una generación o revisión más nueva ni rehabilita
      // tarifario_snapshot_publicable. SECURITY INVOKER.
      // Migración 256. Guarda el diagnóstico de disponibilidad SOLO si la publicación de esa generación sigue vigente.
      // Migración 258. Registra la composición publicada solo si esa generación es la publicada y vigente (SECURITY DEFINER con candado de rol).
      registrar_composicion_publicada: {
        Args: { p_paquete_id: number; p_generacion: number; p_regla: number; p_filas: Json };
        Returns: boolean;
      };
      registrar_diagnostico_tarifario: {
        Args: { p_paquete_id: number; p_generacion: number; p_diagnostico: string };
        Returns: boolean;
      };
      marcar_generacion_fallida: {
        // #352: `p_automatico` opcional (default false en la base) — true solo cuando el llamador es una regeneración EN SEGUNDO
        // PLANO (ver `enSegundoPlano()` en paquetes/actions.ts); sube (con OR, nunca lo baja un fallo manual)
        // armado_paquetes.tarifario_fallo_automatico, que alimenta el aviso persistente del listado. Nunca oculta nada por su
        // cuenta — el ocultamiento preciso ya lo decide tarifario_evaluar_ocultar/tarifario_invalidar al momento del cambio.
        Args: { p_paquete_id: number; p_generacion: number; p_revision_capturada: number; p_error: string; p_automatico?: boolean };
        Returns: undefined;
      };
      // #352: cubre el fallo DEFINITIVO de iniciar_generacion_tarifario MISMO, que no llega a producir ningún token de
      // generación/revisión de un intento EXITOSO que marcar_generacion_fallida pueda exigir. Solo la llama
      // generarTarifario cuando opciones.segundoPlano es true Y el fallo no es transitorio (timeout/bloqueo temporal/
      // deadlock). p_generacion_observada/p_revision_observada vienen de lo que iniciar_generacion_tarifario observó
      // DENTRO de su propia operación SQL (nunca una lectura aparte) — el UPDATE solo actúa si la generación Y la
      // revisión VIGENTES siguen siendo exactamente esas, así nunca pisa una generación posterior (en curso, ya
      // publicada, o simplemente invalidada por un cambio de fuente distinto que dejó el paquete en 'pendiente').
      marcar_fallo_inicio_automatico: {
        Args: { p_paquete_id: number; p_error: string; p_generacion_observada: number; p_revision_observada: number };
        Returns: undefined;
      };
      // Migración 164. RPC de dinero de los pagos previos de una cotización.
      // Solo otorgados a `service_role`; vuelven a validar rol/tenant/estado con
      // FOR UPDATE. Devuelven 'OK' o 'OK|<id>' / un mensaje de error en texto.
      registrar_pago_previo: {
        Args: {
          p_cotizacion_id: number;
          p_valor: number;
          p_moneda: string;
          p_trm: number;
          p_forma_pago: string;
          p_referencia: string;
          p_fecha_pago: string;
          p_usuario_id: string;
          p_idempotency_key: string;
          p_snapshot?: Json;
          p_exigido_total_moneda?: number;
          p_pct_efectivo?: number;
        };
        Returns: string;
      };
      anular_pago_previo: {
        Args: { p_pago_id: number; p_motivo?: string | null; p_usuario_id: string };
        Returns: string;
      };
      transferir_pagos_previos_a_abonos: {
        Args: { p_cotizacion_id: number; p_numero_contrato: string; p_usuario_id: string };
        Returns: string;
      };
      // Migración 164 (Commit 5). Conversión atómica de UNA cotización manual a
      // UN SOLO contrato en una única transacción: valida mínimo congelado →
      // genera número (función real) → crea venta + hijas + condiciones → transfiere
      // pagos previos a abonos → reclasifica 280510→280505 → crea CxP + asientos
      // de costo/proveedor → enlaza cotizacion_id → cambia estado. Idempotente
      // (replay devuelve la venta existente). INVOKER, solo `service_role`.
      // Devuelve el `numero_contrato` (o "ERROR: ..." en texto).
      convertir_cotizacion_a_contrato: {
        Args: { p_cotizacion_id: number; p_usuario_id: string };
        Returns: string;
      };
      // ── Edición de cotizaciones dinámicas (migraciones 216/217, #39) ─────
      // RPC SECURITY DEFINER, SOLO service_role. Errores: `EDICION_39_<X>: …`.
      crear_cotizacion_manual: {
        Args: { p_usuario_id: string; p_tenant: string; p_cabecera: Json; p_servicios: Json };
        Returns: number;
      };
      // Migración 286 (#97): lo mismo + acuerdo de comisión del aliado (aliado por id, BNC explícita), en una sola transacción. SOLO service_role.
      // Migración 286 (#97): ¿rige la regla NETO nueva (corte definitivo fijado)? SOLO service_role.
      p97_regla_neto_activa: { Args: Record<string, never>; Returns: boolean };
      // Migración 286 (#97): materializa UNA vez la comisión exigible desde el plan sellado cuando el contrato está confirmado (la llama la confirmación de #75). Idempotente.
      materializar_comision_b2b: { Args: { p_numero: string }; Returns: number | null };
      // Migración 286 (#97): interruptor EXPLÍCITO del ciclo de vida de la comisión (el manual nace pendiente solo con el ciclo encendido). SOLO service_role.
      p97_ciclo_comision_activo: { Args: Record<string, never>; Returns: boolean };
      p97_dependencias_comision_faltantes: { Args: Record<string, never>; Returns: string | null };
      crear_cotizacion_manual_con_acuerdo: {
        Args: { p_usuario_id: string; p_tenant: string; p_cabecera: Json; p_servicios: Json; p_aliado_id: number; p_bnc: number };
        Returns: number;
      };
      // Migración 317 (#48): dinámica B2B normal con precio NETO sellado (aliado por id). SOLO service_role. Errores: `COMPARATIVA_DATOS: …`.
      crear_cotizacion_manual_neto: {
        Args: { p_usuario_id: string; p_tenant: string; p_cabecera: Json; p_servicios: Json; p_aliado_id: number; p_reconoce: boolean; p_autorizar: boolean };
        Returns: number;
      };
      // ── Paquete 100 % dinámico (migración 274, #82). Errores: `DIN_82_<X>: …` ─────
      crear_cotizacion_din: {
        Args: { p_usuario_id: string; p_tenant: string; p_paquete_id: number; p_cabecera: Json; p_servicios: Json };
        Returns: number;
      };
      // Migración 275 (#82, auditoría): canales externos, hoteles vinculables, guardado atómico, conteo de uso de destino.
      crear_cotizacion_din_externa: {
        Args: { p_canal: string; p_actor: string | null; p_paquete_id: number; p_cabecera: Json; p_servicios: Json };
        Returns: number;
      };
      guardar_paquete_din: {
        Args: { p_id: number | null; p_cabecera: Json; p_vuelos: Json; p_hoteles: Json; p_servicios: Json };
        Returns: number;
      };
      hotel_vinculable_din: { Args: { p_hotel: number }; Returns: boolean };
      hoteles_vinculables_din: { Args: Record<string, never>; Returns: { id: number; nombre: string; destino_id: number | null }[] };
      uso_destino_din: { Args: { p_destino: number }; Returns: { tabla: string; n: number }[] };
      editar_cotizacion_din: {
        Args: { p_usuario_id: string; p_cotizacion_id: number; p_rev_esperada: number; p_motivo: string; p_servicios: Json; p_cambios: Json };
        Returns: number;
      };
      registrar_costos_cotizacion_din: {
        Args: { p_usuario_id: string; p_cotizacion_id: number; p_costos: Json };
        Returns: string[];
      };
      marcar_version_mostrada: {
        Args: { p_usuario_id: string; p_cotizacion_id: number; p_version: number };
        Returns: undefined;
      };
      convertir_cotizacion_din: {
        Args: { p_cotizacion_id: number; p_usuario_id: string };
        Returns: string;
      };
      editar_servicios_cotizacion_manual: {
        Args: {
          p_usuario_id: string; p_cotizacion_id: number; p_rev_esperada: number; p_motivo: string;
          p_servicios: Json; p_cambios: Json;
        };
        Returns: number;
      };
      actualizar_recobro_ninos_manual: {
        Args: { p_usuario_id: string; p_cotizacion_id: number; p_rev_esperada: number; p_motivo: string; p_cambios: Json };
        Returns: number;
      };
      // Wrappers INVOKER (solo service_role): la ÚNICA puerta de pago, anulación y
      // conversión manual. Llaman la 198 sin cambios con la autorización de su
      // transacción. Mismo retorno que la RPC que envuelven.
      registrar_pago_previo_rev: {
        Args: {
          p_cotizacion_id: number;
          p_valor: number;
          p_moneda: string;
          p_trm: number;
          p_forma_pago: string;
          p_referencia: string;
          p_fecha_pago: string;
          p_usuario_id: string;
          p_idempotency_key: string;
          p_rev_esperada: number;
          p_snapshot?: Json;
          p_exigido_total_moneda?: number;
          p_pct_efectivo?: number;
        };
        Returns: string;
      };
      anular_pago_previo_controlado: {
        Args: { p_pago_id: number; p_usuario_id: string; p_motivo?: string | null };
        Returns: string;
      };
      convertir_cotizacion_manual_controlada: {
        Args: { p_cotizacion_id: number; p_usuario_id: string };
        Returns: string;
      };
      // authenticated: ¿la edición está habilitada (frontera activa, sin suspensión)?
      edicion_cotizaciones_habilitada: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      // ── Cotizaciones comparativas (migración 211, #35) ───────────────────
      // Todas SECURITY DEFINER con search_path fijo. Errores: `COMPARATIVA_<X>: …`.
      // `crear…`, `registrar_validacion…`, `elegir…publica` y `registrar_solicitud…`:
      // SOLO service_role. `elegir…sesion`, `resolver_solicitud…` y el listado B2B:
      // authenticated, con la identidad de auth.uid() (nunca un parámetro).
      crear_cotizacion_comparativa: {
        Args: { p_usuario_id: string | null; p_cabecera: Json; p_servicios: Json; p_opciones: Json; p_aliado_id: number | null };
        Returns: number;
      };
      registrar_validacion_comparativa: {
        Args: {
          p_madre_id: number; p_opcion_ref: string; p_acomodacion_ref: string; p_version: number; p_canal: string;
          p_actor_id: string | null; p_precio_reliquidado: number; p_moneda: string; p_disponibilidad_ok: boolean;
          p_datos_cliente: Json | null;
        };
        Returns: string;
      };
      elegir_opcion_comparativa_sesion: { Args: { p_validacion: string; p_clave: string }; Returns: number };
      elegir_opcion_comparativa_publica: { Args: { p_validacion: string; p_clave: string }; Returns: number };
      registrar_solicitud_comparativa: {
        Args: {
          p_madre_id: number; p_opcion_ref: string; p_acomodacion_ref: string; p_version: number; p_nombre: string;
          p_telefono: string | null; p_email: string | null; p_nota: string | null; p_clave: string; p_ip_huella: string | null;
        };
        Returns: Json;
      };
      resolver_solicitud_comparativa: {
        Args: { p_solicitud: number; p_decision: string; p_motivo: string | null; p_clave: string | null };
        Returns: number | null;
      };
      // #50 (migración 222): igual que las dos anteriores, con la modalidad PVP/NETO de la hija B2B.
      registrar_validacion_comparativa_n50: {
        Args: {
          p_madre_id: number; p_opcion_ref: string; p_acomodacion_ref: string; p_version: number; p_canal: string;
          p_actor_id: string | null; p_precio_reliquidado: number; p_moneda: string; p_disponibilidad_ok: boolean;
          p_datos_cliente: Json | null; p_modalidad: string | null; p_reconoce: boolean | null; p_autorizar: boolean | null;
        };
        Returns: string;
      };
      resolver_solicitud_comparativa_n50: {
        Args: {
          p_solicitud: number; p_decision: string; p_motivo: string | null; p_clave: string | null;
          p_modalidad: string | null; p_reconoce: boolean | null; p_autorizar: boolean | null;
        };
        Returns: number | null;
      };
      comparativas_b2b_visibles: {
        Args: Record<string, never>;
        Returns: {
          id: number; codigo: string; share_token: string; estado: string; tipo: string; destino: string | null;
          fecha_salida: string | null; fecha_regreso: string | null; moneda: string | null; vigencia_hasta: string | null;
          created_at: string; opciones: Json; hija: Json | null;
        }[];
      };
      // Migración 164 (Commit 6). Único RPC de escritura de `restriccion_overrides`
      // para excepciones a restricciones de condiciones de pago del contrato.
      // INVOKER, solo `service_role`; re-verifica rol=superadmin+activo, tenant
      // del actor vs. tenant del contrato y que la condición pertenezca al
      // contrato. Nunca toca `contrato_condiciones` (candado de inmutabilidad
      // aparte, vía trigger). Devuelve el id del override creado.
      registrar_override_restriccion: {
        Args: {
          p_numero_contrato: string;
          p_contrato_condicion_id: number | null;
          p_restriccion_afectada: string;
          p_motivo: string;
          p_usuario_id: string;
        };
        Returns: number;
      };
      // Migración 165. Congela el snapshot de condiciones de pago (ya calculado
      // en TypeScript con los módulos puros de la 164) para un contrato que NO
      // nace de una cotización manual — tarifario/reservar/programas/carrito.
      // INVOKER, solo `service_role`; re-valida rol/tenant/contrato y hace
      // no-op seguro si el contrato ya tiene condiciones congeladas (nunca
      // duplica). Devuelve el `numero_contrato` (o levanta excepción).
      congelar_condiciones_contrato: {
        Args: {
          p_numero_contrato: string;
          p_snapshot: Json;
          p_moneda: string;
          p_trm: number;
          p_usuario_id: string;
        };
        Returns: string;
      };
      siguiente_numero_contrato: {
        Args: Record<PropertyKey, never>;
        Returns: string;
      };
      // Migración 159. Generador único por tenant — devuelve el número
      // COMPLETO ya prefijado (DTM-#### / MIN-00-####).
      siguiente_numero_contrato_para_tenant: {
        Args: { p_tenant: string };
        Returns: string;
      };
      // Migración 287: reserva de consecutivo (Mayorista puede devolver un DTM liberado + ticket; Minorista y secuencia devuelven ticket nulo).
      reservar_numero_contrato: {
        Args: { p_tenant: string };
        Returns: { numero: string; token: string | null }[];
      };
      // Migración 287: motivos por los que un DTM pendiente NO puede liberarse para reutilización (solo superadmin; vacío = candidato).
      contrato_reuso_preview: {
        Args: { p_numero: string };
        Returns: string[];
      };
      eliminar_contrato: {
        Args: { p_numero: string; p_reusar: boolean };
        Returns: undefined;
      };
      // Migración 151. Reemplaza la regla comisionable de un programa y sus
      // salidas en una sola transacción (UPDATE + DELETE + INSERT) — evita
      // que un DELETE exitoso seguido de un INSERT fallido deje el programa
      // sin salidas. p_regla y p_salidas se pasan como jsonb; el shape real
      // lo define SalidaInput/ReglaComisionableInput en actions.ts. Desde la
      // migración 161, p_regla también acepta `modalidadMk` ('historica' |
      // 'base_neta_impuestos_al_final'). Desde la 163 acepta además
      // `impuestoPorAcomodacion`; ambas claves ausentes conservan lo guardado.
      guardar_programa_salidas: {
        Args: { p_programa_id: number; p_regla: Json; p_salidas: Json };
        Returns: undefined;
      };
      // Migración 244 (#88). Reemplazo atómico del catálogo de hoteles de un
      // programa por hotel y vigencia; rechaza vigencias solapadas.
      guardar_programa_hoteles: {
        Args: { p_programa_id: number; p_hoteles: Json };
        Returns: undefined;
      };
      // Migración 365 (#461). Guarda atómicamente la modalidad de precio del proveedor (neto | pvp_proveedor + regla comisionable) y los hoteles/vigencias/noches.
      programa_guardar_hoteles_precio_proveedor: {
        Args: { p_programa_id: number; p_hoteles: Json; p_regla: Json };
        Returns: undefined;
      };
      // Migración 246 (#409). Reemplazo atómico de los blackouts de un programa: valida todo antes de borrar; devuelve cuántos guardó.
      guardar_programa_blackouts: {
        Args: { p_programa_id: number; p_blackouts: Json };
        Returns: number;
      };
      // Migración 246. Reemplazo atómico del itinerario (y opcionalmente del total de días); un publicado no puede quedar incompleto.
      guardar_programa_dias: {
        Args: { p_programa_id: number; p_dias: Json; p_total_dias?: number | null };
        Returns: number;
      };
      // Migración 152. Actualiza modalidad/estado de emisión/estado de pago
      // de un bloqueo y registra el cambio en bloqueo_cambios en una sola
      // transacción (SELECT ... FOR UPDATE + UPDATE + INSERT) — evita que un
      // fallo del INSERT del historial deje el bloqueo modificado sin rastro.
      actualizar_control_bloqueo: {
        Args: {
          p_bloqueo_id: number;
          p_modalidad_emision: string;
          p_estado_emision: string;
          p_estado_pago: string;
          p_nota: string;
        };
        Returns: undefined;
      };
      // Migración 194 (tareas 2 y 3): operaciones atómicas de Vuelos. Todas
      // SECURITY DEFINER con autorización por rol/agencia/contrato dentro de la
      // función; las que cambian cupos son idempotentes por p_operacion_id.
      trasladar_cupos: {
        Args: { p_origen: number; p_destino: number; p_cantidad: number; p_motivo: string | null; p_operacion_id: string };
        Returns: Json;
      };
      mover_pasajero: {
        Args: {
          p_silla_id: number; p_destino: number; p_modo: "solo_datos" | "con_cupo";
          p_acepta_tarifa_distinta: boolean; p_motivo: string | null; p_operacion_id: string;
        };
        Returns: Json;
      };
      retirar_cupo: {
        Args: { p_silla_id: number; p_motivo: string | null; p_operacion_id: string };
        Returns: Json;
      };
      cambiar_estado_silla: {
        Args: { p_silla_id: number; p_estado: "disponible" | "no_vendida" | "devuelta"; p_motivo: string; p_devolucion_real: boolean };
        Returns: Json;
      };
      // Migración 201: solo se tipa la firma CON la versión de la silla
      // (`p_esperado.updated_at`). La firma vieja (p_silla_id, p_referencia)
      // sigue en la base sin esa comprobación, solo para desplegar la migración
      // antes que el código; el código nuevo no debe usarla.
      asignar_contrato_manual: {
        Args: { p_silla_id: number; p_referencia: string; p_esperado: Json };
        Returns: Json;
      };
      // Migración 201: con versión y con el plazo EN la misma acción (si el
      // pasajero se queda, queda retenido en plazo). La firma vieja
      // (p_silla_id) sigue en la base solo por compatibilidad y caduca.
      quitar_contrato_manual: {
        Args: { p_silla_id: number; p_plazo: string | null; p_esperado: Json };
        Returns: Json;
      };
      // Migración 201: reemplaza la referencia manual en una sola operación.
      editar_contrato_manual: {
        Args: { p_silla_id: number; p_referencia: string; p_esperado: Json };
        Returns: Json;
      };
      // Migración 201: igual que asignar_contrato_manual — solo la firma con
      // versión; liberar_silla(p_silla_id) (194) queda en la base sin ella.
      liberar_silla: {
        Args: { p_silla_id: number; p_esperado: Json };
        Returns: Json;
      };
      editar_pasajero_silla: {
        Args: { p_silla_id: number; p_datos: Json };
        Returns: Json;
      };
      // Migración 195 (fase B-bis): crear/eliminar un bloqueo de forma atómica.
      crear_bloqueo: {
        Args: { p_datos: Json; p_cupos: number };
        Returns: Json;
      };
      eliminar_bloqueo: {
        Args: { p_bloqueo_id: number };
        Returns: Json;
      };
      // Migración 196: vence reservas pendientes con plazo < día de negocio (solo service_role).
      liberar_vencidas: {
        Args: { p_hoy?: string | null };
        Returns: Json;
      };
      // Migración 197 (W7): confirma venta + sillas en una transacción (RLS de quien llama).
      confirmar_venta: {
        Args: { p_numero: string };
        Returns: Json;
      };
      // Migración 156. Mismo patrón que actualizar_control_bloqueo, para
      // empaquetados: actualiza record/estado_emision/estado_pago y registra
      // el cambio en empaquetado_cambios en una sola transacción.
      actualizar_control_empaquetado: {
        Args: {
          p_empaquetado_id: number;
          p_record: string | null;
          p_estado_emision: string | null;
          p_estado_pago: string | null;
          p_nota: string | null;
        };
        Returns: undefined;
      };
      // Migración 157. Reemplaza atómicamente los tramos de contrato_vuelos
      // de un contrato — ver el comentario de cabecera de la migración.
      // Devuelve los tramos YA guardados (con id real) para que el cliente
      // sincronice su estado local sin depender solo de router.refresh().
      guardar_tramos_contrato: {
        Args: {
          p_numero_contrato: string;
          p_tramos: Json;
        };
        Returns: Database["public"]["Tables"]["contrato_vuelos"]["Row"][];
      };
      // Migración 157. Estado de emisión 1:1 del contrato (no por tramo) +
      // historial, mismo patrón que actualizar_control_empaquetado.
      actualizar_estado_emision_contrato: {
        Args: {
          p_numero_contrato: string;
          p_estado_emision: string | null;
          p_nota: string | null;
        };
        Returns: undefined;
      };
      // Migración 167. Reconcilia atómicamente cuántas sillas de un bloqueo
      // tiene asignadas un contrato con `p_holders_nuevo` (pasajeros que
      // consumen silla — nunca infantes, ver lib/reservar/pasajeros.ts::
      // pasajeroConsumeSilla). `holders_total` es el resultado final; 0 si el
      // contrato no usa sillas propias (porción terrestre/empaquetado/
      // dinámico). `silla_ids` son las sillas activas del contrato tras el
      // ajuste — los flujos de CREACIÓN los usan para escribir el snapshot
      // cosmético de nombre/documento sobre esas sillas exactas.
      ajustar_sillas_por_pasajeros: {
        Args: {
          p_numero_contrato: string;
          p_holders_nuevo: number;
        };
        Returns: { holders_total: number; silla_ids: number[] }[];
      };
      // Migración 167 (segunda revisión de alto riesgo). Reemplazo
      // transaccional de los pasajeros de un contrato YA CREADO (EDICIÓN,
      // exige sesión de usuario interno real): recalcula es_infante
      // server-side, exige responsable_id para todo infante NUEVO — la
      // autoridad real es el trigger de la tabla, con la ÚNICA excepción de
      // un id congelado en `_pasajeros_exentos_167` (infantes que ya
      // existían sin vínculo al aplicar la migración) —, conserva el id de
      // las filas que ya existían (upsert en dos pasadas: no-infantes
      // primero, luego infantes con su responsable_id ya resuelto — nunca
      // borra-y-reinserta-todo ni deja un estado intermedio inválido), y
      // reconcilia el inventario de sillas del bloqueo en la MISMA
      // transacción. `p_pasajeros` es un arreglo de objetos con claves
      // id?/nombre/tipoId/identificacion/fechaNacimiento/responsableOrden
      // (responsableOrden es 1-based, posición dentro de este mismo arreglo).
      // B23: reloj de la base, de solo lectura — la app prevalida edades con
      // el MISMO current_date que usará la escritura (migración 167).
      fecha_referencia_servidor: {
        Args: Record<string, never>;
        Returns: string;
      };
      // Migración 168 — RPC ESTRECHO para alta/edición de UN infante (sin
      // silla) directamente desde el detalle de un vuelo. El cliente nunca
      // manda numero_contrato/responsable_id: manda la silla CONCRETA del
      // adulto responsable (p_silla_responsable_id, real en p_bloqueo_id) y
      // el server resuelve el contrato efectivo (orgánico o contrato_manual)
      // y al responsable por documento. Nunca toca sillas/capacidad/holders/
      // precios/CxP/contrato_items — ver cabecera de la migración 168.
      guardar_infante_vuelo: {
        Args: {
          p_bloqueo_id: number;
          p_silla_responsable_id: number;
          p_infante_id: number | null;
          p_nombres: string;
          p_apellidos: string;
          p_tipo_doc: string;
          p_numero_doc: string;
          p_fecha_nacimiento: string;
        };
        Returns: {
          id: number;
          nombre: string;
          tipo_id: string;
          identificacion: string | null;
          fecha_nacimiento: string | null;
          responsable_id: number | null;
          numero_contrato: string;
        }[];
      };
      guardar_pasajeros_contrato: {
        Args: {
          p_numero_contrato: string;
          p_pasajeros: Json;
        };
        Returns: {
          id: number;
          nombre: string;
          tipo_id: string;
          identificacion: string | null;
          fecha_nacimiento: string | null;
          es_infante: boolean;
          responsable_id: number | null;
          orden: number;
        }[];
      };
      // Migración 167 (segunda revisión de alto riesgo). Mismo mecanismo que
      // guardar_pasajeros_contrato, para la CREACIÓN de un contrato nuevo —
      // solo `service_role` (la reserva puede venir de un usuario B2B
      // externo, que nunca pasaría el candado de rol interno de
      // guardar_pasajeros_contrato). Exige un p_usuario_id real y activo —
      // mismo patrón que congelar_condiciones_contrato (migración 165).
      // `p_holders_min`: piso de sillas a reservar (composición de
      // habitaciones) — nunca menos que eso, ni menos que los pasajeros
      // reales (no infante) de este payload; permite crear con la lista de
      // pasajeros vacía (convertirCotizacion con override de superadmin) sin
      // sub-reservar sillas. Pasajeros + responsables + sillas se confirman
      // o revierten JUNTOS: un fallo de capacidad nunca deja ni pasajeros ni
      // sillas a medias (cierra B5).
      // Migración 201: libera a mano una retención en plazo SIN contrato y
      // vencida, solo si la silla sigue en la versión mostrada (updated_at).
      liberar_retencion_vencida: {
        Args: { p_silla_id: number; p_esperado: Json };
        Returns: Json;
      };
      // Migración 201: crear_pasajeros_contrato + copia (todo o nada, nunca
      // sobre una silla con datos) de los datos del pasajero a sus sillas, en
      // UNA transacción. p_datos_pasajeros: un objeto por pasajero del payload,
      // en el mismo orden. Solo service_role.
      crear_pasajeros_contrato_con_sillas: {
        Args: {
          p_numero_contrato: string;
          p_pasajeros: Json;
          p_holders_min: number;
          p_usuario_id: string;
          p_comun: Json;
          p_datos_pasajeros: Json;
        };
        Returns: {
          id: number;
          nombre: string;
          tipo_id: string;
          identificacion: string | null;
          fecha_nacimiento: string | null;
          es_infante: boolean;
          responsable_id: number | null;
          orden: number;
        }[];
      };
      // Migración 201: crear_pasajeros_contrato_multi + copia por record en la
      // misma transacción. p_comun_por_bloqueo: [{ bloqueoId, comun }].
      crear_pasajeros_contrato_multi_con_sillas: {
        Args: {
          p_numero_contrato: string;
          p_pasajeros: Json;
          p_reservas_sillas: Json;
          p_usuario_id: string;
          p_comun_por_bloqueo: Json;
          p_datos_pasajeros: Json;
        };
        Returns: {
          id: number;
          nombre: string;
          tipo_id: string;
          identificacion: string | null;
          fecha_nacimiento: string | null;
          es_infante: boolean;
          responsable_id: number | null;
          orden: number;
        }[];
      };
      crear_pasajeros_contrato: {
        Args: {
          p_numero_contrato: string;
          p_pasajeros: Json;
          p_holders_min: number;
          p_usuario_id: string;
        };
        Returns: {
          id: number;
          nombre: string;
          tipo_id: string;
          identificacion: string | null;
          fecha_nacimiento: string | null;
          es_infante: boolean;
          responsable_id: number | null;
          orden: number;
        }[];
      };
      crear_pasajeros_contrato_multi: {
        Args: {
          p_numero_contrato: string;
          p_pasajeros: Json;
          p_reservas_sillas: Json;
          p_usuario_id: string;
          // B23: se eliminó `p_fecha_referencia_fallback`. La referencia de
          // edad la resuelve Postgres (fecha_salida o current_date); la app
          // la LEE con `fecha_referencia_servidor` para prevalidar, nunca la
          // impone. Si vuelve a aparecer aquí, el agujero está reabierto.
        };
        Returns: {
          id: number;
          nombre: string;
          tipo_id: string;
          identificacion: string | null;
          fecha_nacimiento: string | null;
          es_infante: boolean;
          responsable_id: number | null;
          orden: number;
        }[];
      };
      // Migración 188 (rama "CRM pasajeros de contratos", renumerada desde
      // 187 porque esa migración 187 real —búsqueda de pasajero por
      // documento, otra rama— ya se aplicó en staging) — lectura
      // paginada de contrato_pasajeros para el CRM, separada de
      // crm_contactos. Solo lectura; filtra por rol interno +
      // puede_ver_contrato/soy_asesor_del_contrato dentro de la propia
      // función. NUNCA devuelve responsable_id/es_infante.
      crm_pasajeros_contrato_buscar: {
        Args: {
          p_busqueda: string | null;
          p_pagina: number;
          p_tam_pagina: number;
        };
        Returns: {
          pasajero_id: number;
          numero_contrato: string;
          tenant: string;
          nombre: string;
          tipo_id: string | null;
          identificacion: string | null;
          fecha_nacimiento: string | null;
          total_filas: number;
        }[];
      };
      // Migración 221 (#68) — «Clientes de contratos» del CRM, UNA FILA POR CONTRATO.
      // Solo lectura sobre `ventas_basica`. El actor y su tenant salen de auth.uid() y de
      // la fila activa de `usuarios`; `p_tenant` solo lo elige el superadmin (el resto
      // queda en su tenant). `venta` solo ve contratos propios y ninguno cuyo asesor
      // equivalga a más de un usuario activo del tenant. Vacío idéntico para ajeno, otro
      // tenant, inexistente y sin permiso. NUNCA devuelve precio, dirección, firma ni
      // `share_token`, y no lee `crm_contactos`.
      crm_contratos_clientes_buscar: {
        Args: {
          p_tenant?: string | null;
          p_busqueda?: string | null;
          p_cursor?: string | null;
          p_tam?: number;
        };
        Returns: {
          numero_contrato: string;
          fecha_venta: string | null;
          cliente: string;
          cliente_documento: string | null;
          cliente_email: string | null;
          cliente_telefono: string | null;
          destino: string | null;
          fecha_salida: string | null;
          fecha_regreso: string | null;
          estado: string | null;
          tipo_asesor: string | null;
          agencia_nombre: string | null;
          freelance_nombre: string | null;
          tenant: string;
          hay_mas: boolean;
        }[];
      };
      crm_contrato_cliente_ficha: {
        Args: { p_numero_contrato: string };
        Returns: {
          numero_contrato: string;
          fecha_venta: string | null;
          cliente: string;
          cliente_documento: string | null;
          cliente_email: string | null;
          cliente_telefono: string | null;
          destino: string | null;
          fecha_salida: string | null;
          fecha_regreso: string | null;
          estado: string | null;
          tipo_asesor: string | null;
          agencia_nombre: string | null;
          freelance_nombre: string | null;
          tenant: string;
        }[];
      };
      // Migración 187 — búsqueda interna de pasajero por documento EXACTO
      // (reutilización de identidad entre contratos). Solo lectura; filtra
      // por rol interno + puede_ver_contrato/soy_asesor_del_contrato dentro
      // de la propia función. NUNCA devuelve id/responsable_id/es_infante —
      // esos son atributos del contrato de origen, no de la persona.
      buscar_pasajero_por_documento: {
        Args: {
          p_tipo_id: string;
          p_identificacion: string;
        };
        Returns: {
          nombre: string;
          nombres: string | null;
          apellidos: string | null;
          fecha_nacimiento: string | null;
          nacionalidad: string | null;
          veces_visto: number;
          ultimo_contrato: string | null;
          ultima_fecha: string | null;
        }[];
      };
      // Migración 171 — escritura financiera atómica del contrato. Solo
      // `service_role` puede ejecutarlas (ver la migración): las llama el
      // servidor con el cliente admin, nunca el navegador.
      registrar_financiero_contrato: {
        Args: {
          p_numero_contrato: string;
          p_tenant: string;
          /** {costo_hotel, costo_aereo, costo_receptivo, costo_asistencia, otros_costos} — claves opcionales. */
          p_costos: Json;
          /** Filas de `cuentas_por_pagar` SIN numero_contrato/tenant (los pone la función). */
          p_cxp: Json;
        };
        /** {creadas: [{id, tipo_proveedor, proveedor, servicio, servicio_id, valor_total}], eliminadas: [id]} */
        Returns: Json;
      };
      revertir_contrato_incompleto: {
        Args: {
          p_numero_contrato: string;
          p_tenant: string;
        };
        Returns: undefined;
      };
      // Migración 205: crea la comisión B2B de una reserva recién creada,
      // validando usuario/rol/tenant/aliado/venta en la base. Devuelve el id.
      registrar_comision_b2b_reserva: {
        Args: { p_numero: string; p_aliado_id: number };
        Returns: number;
      };
      // Migración 355: valida los términos B2B de Programas contra la config
      // VIGENTE (bloquea `programas` for update), y solo si coinciden numera +
      // crea la venta + registra la comisión, todo en una sola transacción.
      // service_role únicamente — ver el encabezado de la migración.
      programa_crear_venta_b2b_atomica: {
        Args: {
          p_tenant: string;
          p_actor: string;
          p_programa_id: number;
          p_aliado_id: number;
          p_base: number | null;
          p_moneda: string | null;
          p_importe_confirmado: number | null;
          p_modo_compra: string;
          p_precio_venta_pvp: number;
          p_venta: Record<string, unknown>;
          /** Migración 369: ganancia de los servicios adicionales antes de la participación y participación del aliado en ella (sobrecarga de 13 parámetros). */
          p_ganancia_servicios?: number;
          p_pct_participacion_servicios?: number;
        };
        Returns: Record<string, unknown>;
      };
      // Migración 355: inserta la fila de aliados_b2b de una reserva de
      // Programa (separada de registrar_comision_b2b_reserva, que sigue
      // sirviendo solo a tarifario/paquetes). service_role únicamente.
      registrar_comision_b2b_programa: {
        Args: {
          p_numero: string;
          p_actor: string;
          p_aliado_id: number;
          p_programa_id: number;
          p_base: number | null;
          p_pct_proveedor: number;
          p_pct_participacion: number;
          p_importe: number;
        };
        Returns: number;
      };
      // Migración 360 (#461): guarda modalidad + regla comisionable + TODA la
      // matriz (categorías/hoteles/precios) de un programa en una sola
      // transacción. authenticated (mi_rol() interno) únicamente.
      // Migración 368 (#461): guardado ATÓMICO, autorizado y serializado de la configuración de servicios adicionales de un programa (valida la configuración resultante).
      programa_guardar_servicios: {
        Args: { p_programa_id: number; p_filas: Json };
        Returns: undefined;
      };
      programa_guardar_matriz_atomica: {
        Args: {
          p_programa_id: number;
          p_modo_matriz: string;
          p_regla_modo: string;
          p_regla_valor: number | null;
          p_regla_pct_comision: number | null;
          p_categorias: Json;
        };
        Returns: undefined;
      };
      // #30 (migración 206): aplica NETO a un contrato manual B2B
      // recién creado — precio = PVP − comisión + fila aliados_b2b descontada,
      // en una sola transacción. Se niega si la comisión no es la esperada.
      aplicar_neto_contrato_manual: {
        Args: { p_numero: string; p_aliado_id: number; p_comision_esperada: number };
        Returns: number;
      };
      // Migración 205: alta manual desde la pestaña Comisiones (venta: solo su
      // contrato B2B y sin comisión previa). Valida rol/tenant/contrato en la base.
      registrar_comision_b2b_manual: {
        Args: {
          p_numero: string; p_aliado: string; p_nit: string; p_tipo_aliado: string; p_aliado_id: number | null;
          p_pct: number; p_recobro: number; p_pct_recobro: number; p_aplica_retencion: boolean; p_pct_retencion: number;
        };
        Returns: number;
      };
      // Migración 291 (#75) — reemisión de tarifas de un NETO pendiente sin pagos (ítems + comisión descontada + total exigible, una transacción).
      reemitir_neto_pendiente: {
        Args: { p_numero: string; p_items: { descripcion: string; adultos: number; ninos: number; tarifaAdulto: number; tarifaNino: number }[]; p_forzar_margen?: boolean };
        Returns: Json;
      };
      // Migración 186 — Dashboard: agregados en base (evita descargar filas
      // completas de ventas/abonos/cupos/CxP/retenciones solo para sumarlas
      // o contarlas en el cliente). Las 6 son SECURITY INVOKER (respetan RLS
      // tal cual), reciben `p_tenant` explícito y devuelven un resultado
      // pequeño — ver supabase/migrations/20260601000186_dashboard_agregados.sql.
      fn_dashboard_contratos_por_estado: {
        Args: { p_tenant: string };
        Returns: { estado: string; n: number }[];
      };
      fn_dashboard_cupos_resumen: {
        Args: Record<PropertyKey, never>;
        Returns: { capacidad: number; ocupados: number; disponibles: number; criticos: number }[];
      };
      fn_dashboard_cupos_activos: {
        Args: { p_hoy: string };
        Returns: { capacidad: number; ocupados: number; disponibles: number; records_disponibles: number; proximos_disponibles: number; proximos_records: number }[];
      };
      fn_dashboard_retenciones_mes: {
        Args: { p_tenant: string; p_periodo: string };
        Returns: number;
      };
      fn_dashboard_cxp_resumen: {
        Args: { p_tenant: string; p_desde: string; p_hasta: string };
        Returns: { total: number; pagadas: number }[];
      };
      fn_dashboard_cartera_por_moneda: {
        Args: { p_tenant: string; p_hoy: string };
        Returns: { moneda: string; al_dia: number; vencida: number; sin_fecha: number; sin_fecha_count: number }[];
      };
      fn_dashboard_ventas_mes: {
        Args: { p_tenant: string; p_periodo: string };
        Returns: { moneda: string; total: number }[];
      };
      // Migración 214 (#32) — registro central de personas. ÚNICA superficie de
      // lectura: búsqueda EXACTA por tenant + tipo + número normalizado,
      // SECURITY DEFINER, con el actor leído de `usuarios` dentro de la función.
      // Las tablas `personas`, `persona_capturas` y `persona_observaciones` no se
      // leen directo desde la app (sin GRANT a anon/authenticated). Devuelve un
      // objeto JSON con como máximo 50 observaciones por página y variantes
      // acotadas; la forma está tipada en lib/personas/consulta.ts.
      buscar_personas_documento: {
        Args: {
          p_tenant: string | null;
          p_tipo_doc: string;
          p_numero: string;
          p_limite?: number;
          p_offset?: number;
        };
        Returns: Json;
      };
      // Migración 219 (#42) — personas de cotizaciones. Las tres fachadas de escritura son
      // SECURITY DEFINER con EXECUTE solo para service_role (las llama lib/personas/consulta.ts
      // desde Server Actions); la lista del CRM es para authenticated (actor = auth.uid()).
      registrar_personas_cotizacion: {
        Args: { p_cotizacion_id: number; p_usuario_id: string | null; p_participantes: Json };
        Returns: Json;
      };
      actualizar_titular_cotizacion: {
        Args: { p_cotizacion_id: number; p_usuario_id: string; p_titular: Json; p_version_esperada: number; p_clave: string };
        Returns: Json;
      };
      sellar_creador_cotizacion: {
        Args: { p_cotizacion_id: number; p_usuario_id: string };
        Returns: string;
      };
      crm_personas_cotizacion_buscar: {
        Args: { p_tenant: string | null; p_texto?: string | null; p_limite?: number; p_offset?: number };
        Returns: Json;
      };
    };
    Enums: {
      rol_usuario:
        | "superadmin"
        | "gerencia"
        | "administracion"
        | "operaciones"
        | "venta"
        | "control_vuelo"
        | "agencia"
        | "freelance"
        | "cliente_final";
      estado_silla:
        | "disponible"
        | "en_plazo"
        | "confirmada"
        | "devuelta"
        | "no_vendida"
        | "cambio"
        | "cambio_entrante"
        // Migración 192: cupo retirado (ya no cuenta ni se vende; la fila queda como historial).
        | "retirada";
      acomodacion_tipo:
        | "sencilla"
        | "doble"
        | "triple"
        | "multiple"
        | "nino"
        | "nino2"
        | "infante";
      temporada_tipo: "ALTA" | "MEDIA" | "BAJA";
      paquete_categoria: "bloqueo" | "porcion_terrestre";
      liquidacion_tipo: "dia" | "noche" | "paquete";
      impuesto_tipo: "tiquete" | "fijo";
      tarifario_modulo: "bloqueo" | "porcion_terrestre" | "servicios" | "dinamico";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

// Helpers de conveniencia
export type Tables<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];
export type TablesInsert<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Insert"];
export type TablesUpdate<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Update"];
export type Enums<T extends keyof Database["public"]["Enums"]> =
  Database["public"]["Enums"][T];

// Tipos de uso frecuente
export type Usuario = Tables<"usuarios">;
export type Venta = Tables<"ventas">;
export type VentaBasica = Database["public"]["Views"]["ventas_basica"]["Row"];
export type EmpaquetadoBasico = Database["public"]["Views"]["empaquetados_basica"]["Row"];
// Lo que el DOCUMENTO del contrato necesita de la venta: ninguna columna
// financiera. Se declara como subconjunto para que la página imprimible pueda
// alimentarlo tanto desde `ventas` (roles administrativos, service-role del
// enlace público) como desde `ventas_basica` (rol `venta`, que no lee la
// tabla base desde la migración 144).
export type VentaDocumento = Pick<
  Venta,
  | "numero_contrato" | "cliente" | "cliente_documento" | "cliente_direccion" | "cliente_telefono"
  | "asesor" | "asesor_firma_nombre" | "asesor_firma_cargo" | "asesor_firma_cc" | "asesor_firma_tel"
  | "estado" | "fecha_emision" | "fecha_salida" | "pax"
  | "plan_nombre" | "tours_traslados" | "asistencia_medica"
  | "titular_nombre" | "titular_documento" | "titular_telefono"
>;
export type Agencia = Tables<"agencias">;
export type Abono = Tables<"abonos">;
export type BloqueoVuelo = Tables<"bloqueos_vuelo">;
export type Silla = Tables<"sillas">;
export type Destino = Tables<"destinos">;
export type Hotel = Tables<"hoteles">;
export type Tarifa = Tables<"tarifas">;
export type ContratoPasajero = Tables<"contrato_pasajeros">;
export type ContratoHotel = Tables<"contrato_hoteles">;
export type ContratoVuelo = Tables<"contrato_vuelos">;
export type ContratoItem = Tables<"contrato_items">;
export type Paquete = Tables<"paquetes">;
export type PaqueteHotel = Tables<"paquete_hoteles">;
export type PaquetePrecio = Tables<"paquete_precios">;
export type RolUsuario = Enums<"rol_usuario">;
export type EstadoSilla = Enums<"estado_silla">;
export type AcomodacionTipo = Enums<"acomodacion_tipo">;
