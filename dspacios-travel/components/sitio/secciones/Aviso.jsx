"use client";

import React from 'react';
import { AlertTriangle } from 'lucide-react';

// Sección AVISO (opcional). datos: { texto }
// Nota destacada al final de una página (ej. un costo aparte, un requisito
// especial). Solo se renderiza cuando hay texto — una página sin aviso no
// muestra ningún bloque vacío.
const Aviso = ({ datos = {} }) => {
  const texto = typeof datos.texto === 'string' ? datos.texto : '';
  if (!texto.trim()) return null;

  return (
    <section className="bg-white py-10">
      <div className="container mx-auto px-4">
        <div className="mx-auto flex max-w-3xl items-start gap-3 rounded-2xl border border-[#d8f511] bg-[#120573]/5 p-5">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#120573]" />
          <p className="whitespace-pre-line text-sm leading-relaxed text-[#120573]">
            {texto}
          </p>
        </div>
      </div>
    </section>
  );
};

export default Aviso;
