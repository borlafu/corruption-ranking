"use client";

import { Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/** Click- and keyboard-driven, unlike a `title` attribute, so it also works on touch. */
function InfoPopover({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-foreground" aria-label={label}>
          <Info className="h-4 w-4" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-3 text-xs leading-relaxed text-muted-foreground" align="start">
        {children}
      </PopoverContent>
    </Popover>
  );
}

/** Shown wherever both penalty figures appear: the Pena column, a suspect's causes, a cause's members. */
export function PenaltyInfo() {
  return (
    <InfoPopover label="¿Qué diferencia hay entre pena impuesta y pena a cumplir?">
      <p className="mb-2 font-semibold text-foreground">Pena impuesta y pena a cumplir</p>
      <p>
        <strong className="text-foreground">Impuesta:</strong> todas las penas que constan en la
        causa, firmes o no. Si se juzgó por piezas, la suma de las sentencias de cada una.
      </p>
      <p className="mt-2">
        <strong className="text-foreground">A cumplir:</strong> solo las sentencias firmes, sin la
        prisión suspendida, nada si hubo indulto total o amnistía o si la persona ha fallecido, y como máximo el límite que fijó
        el tribunal cuando consta. Si no consta ninguno, el máximo legal de 20 años de prisión
        (art. 76 del Código Penal).
      </p>
      <p className="mt-2">
        No es el tiempo pasado en prisión ni lo que queda por cumplir hoy: una pena antigua puede
        estar ya cumplida, y los beneficios penitenciarios y el tercer grado no figuran en las
        fuentes. Si un tribunal fijó un límite que no consta aquí, la cifra a cumplir puede ser mayor
        que la real. El máximo legal es una estimación: solo un tribunal decide si las penas se
        acumulan, y la ley fija además otro límite, el triple de la pena más grave, que aquí no se
        calcula.
      </p>
    </InfoPopover>
  );
}

/** Shown wherever "Año" appears: the column, the filter and the chart all read `startYear`. */
export function YearInfo() {
  return (
    <InfoPopover label="¿Qué significa el año?">
      <p className="mb-2 font-semibold text-foreground">Año de entrada en la causa</p>
      <p>
        El año en que esa persona entró en el caso: cuando un juzgado la citó por primera vez como
        investigada, procesada o acusada. No es el año de los hechos, ni el de apertura del caso, ni
        el de la sentencia.
      </p>
      <p className="mt-2">
        Por eso una misma causa abarca varios años: en el Caso Koldo hay implicados que entraron en
        2023 y otros en 2026.
      </p>
    </InfoPopover>
  );
}
