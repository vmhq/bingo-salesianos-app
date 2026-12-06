-- Nuevo formato de curso: "1º Medio C HC" (letra antes de la modalidad, símbolo º).
-- Convierte los registros guardados con el formato antiguo ("1° Medio HC C", "7° Básico A").
update alumnos
set curso = regexp_replace(replace(curso, '°', 'º'), '^(\dº Medio) (HC|TP) ([A-E])$', '\1 \3 \2')
where curso like '%°%' or curso ~ ' Medio (HC|TP) [A-E]$';
