const express = require('express');
const cors = require('cors');
require('dotenv').config();
const pool = require('./db');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'connected' });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { usuario, contrasena } = req.body;
    if (!usuario || !contrasena) {
      return res.status(400).json({ error: 'Faltan credenciales' });
    }
    const [rows] = await pool.query(
      `SELECT u.idUsuario, u.idPersona, u.idRol, u.nombreUsuario, u.estado,
              p.dni, p.nombres, p.apellidos, p.correo
       FROM UsuarioSistema u
       INNER JOIN Persona p ON u.idPersona = p.idPersona
       WHERE (u.nombreUsuario = ? OR p.dni = ? OR p.correo = ?)
         AND u.claveHash = ?
         AND u.estado = 'ACTIVO'
       LIMIT 1`,
      [usuario, usuario, usuario, contrasena]
    );
    if (rows.length > 0) {
      await pool.query('UPDATE UsuarioSistema SET ultimoAcceso = NOW() WHERE idUsuario = ?', [rows[0].idUsuario]);
      const user = rows[0];
      const rol = user.idRol === 2 ? 'RECEPCION' : user.idRol === 3 ? 'MEDICO' : user.idRol === 4 ? 'PACIENTE' : 'ADMIN';
      return res.json({ ...user, rol });
    }
    const [pacRows] = await pool.query(
      `SELECT pa.idPersona, pa.codigoPaciente, p.dni, p.nombres, p.apellidos, p.correo
       FROM Paciente pa
       INNER JOIN Persona p ON pa.idPersona = p.idPersona
       WHERE (p.dni = ? OR p.correo = ?)
         AND (p.dni = ? OR pa.codigoPaciente = ?)
         AND pa.estadoPaciente = 'ACTIVO'
       LIMIT 1`,
      [usuario, usuario, contrasena, contrasena]
    );
    if (pacRows.length === 0) {
      return res.status(401).json({ error: 'Credenciales inválidas' });
    }
    res.json({
      idUsuario: pacRows[0].idPersona,
      idPersona: pacRows[0].idPersona,
      nombreUsuario: pacRows[0].correo || pacRows[0].dni,
      dni: pacRows[0].dni,
      nombres: pacRows[0].nombres,
      apellidos: pacRows[0].apellidos,
      correo: pacRows[0].correo,
      codigoPaciente: pacRows[0].codigoPaciente,
      rol: 'PACIENTE'
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/sedes', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT idSede, codigoSede, nombre, direccion, telefono, estado
       FROM SedeClinica
       WHERE estado = 'OPERATIVA'
       ORDER BY idSede`
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/sedes', async (req, res) => {
  try {
    const { codigoSede, nombre, direccion, telefono, estado } = req.body;
    const [result] = await pool.query(
      `INSERT INTO SedeClinica (codigoSede, nombre, direccion, telefono, estado)
       VALUES (?, ?, ?, ?, ?)`,
      [codigoSede, nombre, direccion, telefono || null, estado || 'OPERATIVA']
    );
    res.status(201).json({ idSede: result.insertId, codigoSede, nombre, direccion, telefono, estado: estado || 'OPERATIVA' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/sedes/:id', async (req, res) => {
  try {
    const { nombre, direccion, telefono, estado } = req.body;
    await pool.query(
      `UPDATE SedeClinica
       SET nombre = COALESCE(?, nombre),
           direccion = COALESCE(?, direccion),
           telefono = COALESCE(?, telefono),
           estado = COALESCE(?, estado)
       WHERE idSede = ?`,
      [nombre, direccion, telefono, estado, req.params.id]
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/servicios', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT idServicio, codigoServicio, nombre, descripcion, precio, estado
       FROM ServicioMedico
       WHERE estado = 'DISPONIBLE'
       ORDER BY idServicio`
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/servicios', async (req, res) => {
  try {
    const { codigoServicio, nombre, descripcion, precio, estado } = req.body;
    const [result] = await pool.query(
      `INSERT INTO ServicioMedico (codigoServicio, nombre, descripcion, precio, estado)
       VALUES (?, ?, ?, ?, ?)`,
      [codigoServicio, nombre, descripcion || null, precio, estado || 'DISPONIBLE']
    );
    res.status(201).json({ idServicio: result.insertId, codigoServicio, nombre, descripcion, precio, estado: estado || 'DISPONIBLE' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/servicios/:id', async (req, res) => {
  try {
    const { nombre, descripcion, precio, estado } = req.body;
    await pool.query(
      `UPDATE ServicioMedico
       SET nombre = COALESCE(?, nombre),
           descripcion = COALESCE(?, descripcion),
           precio = COALESCE(?, precio),
           estado = COALESCE(?, estado)
       WHERE idServicio = ?`,
      [nombre, descripcion, precio, estado, req.params.id]
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/medicos', async (req, res) => {
  try {
    const { especialidad, idSede } = req.query;
    let sql = `
      SELECT m.idPersona AS idMedico,
             pe.dni,
             pe.nombres,
             pe.apellidos,
             CONCAT(pe.nombres, ' ', pe.apellidos) AS nombreCompleto,
             pe.telefono,
             pe.correo,
             MAX(u.nombreUsuario) AS nombreUsuario,
             m.numeroColegiatura,
             m.especialidad,
             m.estadoDisponibilidad,
             ${idSede ? `${Number(idSede)} AS idSede,` : 'MIN(COALESCE(ms.idSede, c.idSede)) AS idSede,'}
             GROUP_CONCAT(DISTINCT COALESCE(ms.idSede, c.idSede) ORDER BY COALESCE(ms.idSede, c.idSede)) AS sedesIds,
             GROUP_CONCAT(DISTINCT s.nombre ORDER BY s.idSede SEPARATOR ' / ') AS nombreSede
      FROM Medico m
      INNER JOIN Persona pe ON m.idPersona = pe.idPersona
      INNER JOIN PersonalClinica pc ON m.idPersona = pc.idPersona
      LEFT JOIN UsuarioSistema u ON m.idPersona = u.idPersona
      LEFT JOIN MedicoSede ms ON m.idPersona = ms.idMedico AND (ms.estado = 'ACTIVO' OR ms.estado IS NULL)
      LEFT JOIN Consultorio c ON m.idConsultorio = c.idConsultorio
      LEFT JOIN SedeClinica s ON COALESCE(ms.idSede, c.idSede) = s.idSede
      WHERE pc.estadoLaboral = 'ACTIVO'
    `;
    const params = [];

    if (especialidad) {
      sql += ` AND LOWER(m.especialidad) = LOWER(?)`;
      params.push(especialidad);
    }

    if (idSede) {
      sql += ` AND (ms.idSede = ? OR c.idSede = ?)`;
      params.push(Number(idSede), Number(idSede));
    }

    sql += ` GROUP BY m.idPersona ORDER BY pe.apellidos, pe.nombres`;

    const [rows] = await pool.query(sql, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/medicos', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const {
      dni,
      nombres,
      apellidos,
      telefono,
      correo,
      contrasena,
      numeroColegiatura,
      especialidad,
      idSede
    } = req.body;

    if (!idSede) {
      conn.release();
      return res.status(400).json({ error: 'Debes seleccionar una sede para el médico.' });
    }

    await conn.beginTransaction();

    const [personaRes] = await conn.query(
      `INSERT INTO Persona (dni, nombres, apellidos, fechaNacimiento, telefono, correo, direccion)
       VALUES (?, ?, ?, '1985-01-01', ?, ?, 'Lima')`,
      [dni, nombres, apellidos, telefono || null, correo || null]
    );
    const idPersona = personaRes.insertId;

    const codigoPersonal = `MED-${String(idPersona).padStart(4, '0')}`;
    await conn.query(
      `INSERT INTO PersonalClinica (idPersona, codigoPersonal, cargo, estadoLaboral)
       VALUES (?, ?, ?, 'ACTIVO')`,
      [idPersona, codigoPersonal, `Médico ${especialidad}`]
    );

    await conn.query(
      `INSERT INTO Medico (idPersona, numeroColegiatura, especialidad, idConsultorio, estadoDisponibilidad)
       VALUES (?, ?, ?, NULL, 'DISPONIBLE')`,
      [idPersona, numeroColegiatura, especialidad]
    );

    await conn.query(
      `INSERT INTO MedicoSede (idMedico, idSede, estado)
       VALUES (?, ?, 'ACTIVO')`,
      [idPersona, Number(idSede)]
    );

    const usuarioFinal = correo || dni;
    const claveFinal = contrasena || 'medico123';
    await conn.query(
      `INSERT IGNORE INTO UsuarioSistema (idPersona, idRol, nombreUsuario, claveHash, intentosFallidos, estado)
       VALUES (?, 3, ?, ?, 0, 'ACTIVO')`,
      [idPersona, usuarioFinal, claveFinal]
    );

    await conn.commit();
    res.status(201).json({
      idMedico: idPersona,
      nombreCompleto: `${nombres} ${apellidos}`,
      nombreUsuario: usuarioFinal,
      numeroColegiatura,
      especialidad,
      idSede: Number(idSede)
    });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

app.post('/api/medicos/:id/sedes', async (req, res) => {
  try {
    const idMedico = Number(req.params.id);
    const { idSede } = req.body;
    if (!idSede) {
      return res.status(400).json({ error: 'Selecciona una sede válida.' });
    }
    const [existe] = await pool.query(
      `SELECT idMedicoSede, estado FROM MedicoSede WHERE idMedico = ? AND idSede = ?`,
      [idMedico, Number(idSede)]
    );
    if (existe.length > 0 && existe[0].estado === 'ACTIVO') {
      return res.status(400).json({ error: 'El médico ya pertenece a esta sede.' });
    }
    await pool.query(
      `INSERT INTO MedicoSede (idMedico, idSede, estado)
       VALUES (?, ?, 'ACTIVO')
       ON DUPLICATE KEY UPDATE estado = 'ACTIVO'`,
      [idMedico, Number(idSede)]
    );
    res.status(201).json({ ok: true, idMedico, idSede: Number(idSede) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/disponibilidad', async (req, res) => {
  try {
    const { idMedico, especialidad, idSede, fecha } = req.query;
    let sql = `
      SELECT dh.idDisponibilidad,
             dh.idMedico,
             COALESCE(dh.idSede, c.idSede) AS idSede,
             dh.fecha,
             dh.horaInicio,
             dh.horaFin,
             dh.estado,
             CONCAT(pe.nombres, ' ', pe.apellidos) AS nombreMedico,
             m.especialidad,
             s.nombre AS nombreSede
      FROM DisponibilidadHorario dh
      LEFT JOIN Medico m ON dh.idMedico = m.idPersona
      LEFT JOIN Persona pe ON m.idPersona = pe.idPersona
      LEFT JOIN Consultorio c ON COALESCE(dh.idConsultorio, m.idConsultorio) = c.idConsultorio
      LEFT JOIN SedeClinica s ON COALESCE(dh.idSede, c.idSede) = s.idSede
      WHERE dh.estado = 'DISPONIBLE'
        AND dh.fecha >= CURRENT_DATE
    `;
    const params = [];

    if (idMedico) {
      sql += ` AND dh.idMedico = ?`;
      params.push(Number(idMedico));
    }

    if (especialidad) {
      sql += ` AND LOWER(m.especialidad) = LOWER(?)`;
      params.push(especialidad);
    }

    if (idSede) {
      sql += ` AND COALESCE(dh.idSede, c.idSede) = ?`;
      params.push(Number(idSede));
    }

    if (fecha) {
      sql += ` AND dh.fecha = ?`;
      params.push(fecha);
    }

    sql += ` ORDER BY dh.fecha, dh.horaInicio`;

    const [rows] = await pool.query(sql, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/disponibilidad', async (req, res) => {
  try {
    const { idMedico, idSede, fecha, horaInicio, horaFin, estado } = req.body;
    if (!idMedico || !fecha || !horaInicio || !horaFin) {
      return res.status(400).json({ error: 'Completa médico, fecha, hora de inicio y hora de fin.' });
    }
    let sedeFinal = idSede ? Number(idSede) : null;
    if (!sedeFinal) {
      const [ms] = await pool.query(
        `SELECT idSede FROM MedicoSede WHERE idMedico = ? AND estado = 'ACTIVO' ORDER BY idMedicoSede ASC LIMIT 1`,
        [Number(idMedico)]
      );
      if (ms.length > 0) sedeFinal = ms[0].idSede;
    }
    const [result] = await pool.query(
      `INSERT INTO DisponibilidadHorario (idMedico, idSede, idConsultorio, fecha, horaInicio, horaFin, estado)
       VALUES (?, ?, NULL, ?, ?, ?, ?)`,
      [Number(idMedico), sedeFinal, fecha, horaInicio, horaFin, estado || 'DISPONIBLE']
    );
    res.status(201).json({ idDisponibilidad: result.insertId, ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/pacientes', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT p.idPersona, pe.dni, pe.nombres, pe.apellidos, pe.telefono, pe.correo,
             p.codigoPaciente, p.estadoPaciente, h.codigoHistoria, h.grupoSanguineo, h.alergias
      FROM Paciente p
      INNER JOIN Persona pe ON p.idPersona = pe.idPersona
      LEFT JOIN HistoriaClinica h ON h.idPaciente = p.idPersona
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/pacientes', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const {
      dni,
      nombres,
      apellidos,
      fechaNacimiento,
      telefono,
      correo,
      direccion,
      codigoPaciente,
      contactoEmergencia,
      contrasena
    } = req.body;

    await conn.beginTransaction();

    const [personaRes] = await conn.query(
      `INSERT INTO Persona (dni, nombres, apellidos, fechaNacimiento, telefono, correo, direccion)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [dni, nombres, apellidos, fechaNacimiento || null, telefono || null, correo || null, direccion || null]
    );

    const idPersona = personaRes.insertId;
    const codPacFinal = codigoPaciente || `PAC-${dni}`;

    await conn.query(
      `INSERT INTO Paciente (idPersona, codigoPaciente, contactoEmergencia, estadoPaciente)
       VALUES (?, ?, ?, 'ACTIVO')`,
      [idPersona, codPacFinal, contactoEmergencia || null]
    );

    const codigoHistoria = `HC-${String(idPersona).padStart(6, '0')}`;
    await conn.query(
      `INSERT INTO HistoriaClinica (codigoHistoria, idPaciente, fechaApertura, estado)
       VALUES (?, ?, CURRENT_DATE, 'CREADA')`,
      [codigoHistoria, idPersona]
    );

    if (contrasena) {
      const [roles] = await conn.query(`SELECT idRol FROM Rol ORDER BY idRol DESC LIMIT 1`);
      const idRolPaciente = roles.length > 0 ? roles[0].idRol : 1;
      await conn.query(
        `INSERT IGNORE INTO UsuarioSistema (idPersona, idRol, nombreUsuario, claveHash, intentosFallidos, estado)
         VALUES (?, ?, ?, ?, 0, 'ACTIVO')`,
        [idPersona, idRolPaciente, correo || dni, contrasena]
      );
    }

    await conn.commit();
    res.status(201).json({ idPersona, codigoPaciente: codPacFinal, codigoHistoria });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

app.get('/api/citas', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT v.*, cm.idPaciente, cm.idMedico
      FROM vw_ReporteCitasAdministrativo v
      LEFT JOIN CitaMedica cm ON v.idCita = cm.idCita
      ORDER BY v.idCita DESC
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/citas', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const { numeroCita, idPaciente, idServicio, idMedico, idDisponibilidad, canalSolicitud, observacion } = req.body;

    await conn.beginTransaction();

    const [actividades] = await conn.query(
      `SELECT COUNT(*) AS total FROM CitaMedica
       WHERE idPaciente = ? AND estado IN ('SOLICITADA', 'CONFIRMADA')`,
      [idPaciente]
    );
    if (actividades[0].total >= 2) {
      await conn.rollback();
      return res.status(400).json({ error: 'RN02: Máximo 2 citas pendientes o confirmadas por paciente.' });
    }

    const [resCita] = await conn.query(
      `INSERT INTO CitaMedica (numeroCita, idPaciente, idServicio, idMedico, idDisponibilidad, canalSolicitud, estado, observacion)
       VALUES (?, ?, ?, ?, ?, ?, 'SOLICITADA', ?)`,
      [numeroCita, idPaciente, idServicio, idMedico || null, idDisponibilidad, canalSolicitud || 'APP_MOVIL', observacion || null]
    );

    await conn.query(
      `UPDATE DisponibilidadHorario SET estado = 'RESERVADO' WHERE idDisponibilidad = ?`,
      [idDisponibilidad]
    );

    const [infoCita] = await conn.query(
      `SELECT sm.nombre AS servicio, DATE_FORMAT(dh.fecha, '%Y-%m-%d') AS fecha, TIME_FORMAT(dh.horaInicio, '%H:%i') AS hora
       FROM ServicioMedico sm
       INNER JOIN DisponibilidadHorario dh ON dh.idDisponibilidad = ?
       WHERE sm.idServicio = ?`,
      [idDisponibilidad, idServicio]
    );
    const detalle = infoCita.length > 0 ? `${infoCita[0].servicio} (${infoCita[0].fecha} ${infoCita[0].hora})` : numeroCita;

    await conn.query(
      `INSERT INTO Notificacion (idPersona, idCita, titulo, mensaje, tipo, leida)
       VALUES (?, ?, 'Cita pendiente de confirmación', ?, 'CITA', 0)`,
      [idPaciente, resCita.insertId, `Tu cita ${numeroCita} de ${detalle} fue registrada y está pendiente de confirmación.`]
    );

    await conn.commit();
    res.status(201).json({ idCita: resCita.insertId, numeroCita, estado: 'SOLICITADA' });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

app.patch('/api/citas/:id/estado', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const { id } = req.params;
    const { estado, motivoCancelacion } = req.body;

    await conn.beginTransaction();

    if (estado === 'EN_ATENCION') {
      const [pagos] = await conn.query(
        `SELECT idPago FROM Pago WHERE idCita = ? AND estado = 'COMPLETADO'`,
        [id]
      );
      if (pagos.length === 0) {
        await conn.rollback();
        return res.status(400).json({ error: 'RN04: No se puede pasar a EN_ATENCION sin un pago COMPLETADO.' });
      }
    }

    const [citas] = await conn.query(
      `SELECT cm.idDisponibilidad, cm.idPaciente, cm.numeroCita, sm.nombre AS servicio
       FROM CitaMedica cm
       INNER JOIN ServicioMedico sm ON cm.idServicio = sm.idServicio
       WHERE cm.idCita = ?`,
      [id]
    );
    if (citas.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Cita no encontrada.' });
    }

    await conn.query(
      `UPDATE CitaMedica SET estado = ?, motivoCancelacion = ? WHERE idCita = ?`,
      [estado, motivoCancelacion || null, id]
    );

    if (estado === 'CANCELADA') {
      await conn.query(
        `UPDATE DisponibilidadHorario SET estado = 'DISPONIBLE' WHERE idDisponibilidad = ?`,
        [citas[0].idDisponibilidad]
      );
    }

    const titulos = {
      CONFIRMADA: 'Cita confirmada',
      CANCELADA: 'Cita cancelada',
      EN_ATENCION: 'Cita en atención',
      ATENDIDA: 'Cita atendida',
      FINALIZADA: 'Cita finalizada'
    };
    const tituloNotif = titulos[estado] || `Actualización de cita (${estado})`;
    await conn.query(
      `INSERT INTO Notificacion (idPersona, idCita, titulo, mensaje, tipo, leida)
       VALUES (?, ?, ?, ?, 'CITA', 0)`,
      [citas[0].idPaciente, Number(id), tituloNotif, `Tu cita ${citas[0].numeroCita} (${citas[0].servicio}) ahora está en estado: ${estado}.`]
    );

    await conn.commit();
    res.json({ idCita: Number(id), estado });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

async function asegurarColumnasHistoria() {
  const [cols] = await pool.query(`SHOW COLUMNS FROM HistoriaClinica`);
  const nombres = cols.map(c => c.Field.toLowerCase());
  if (!nombres.includes('antecedentes')) {
    await pool.query(`ALTER TABLE HistoriaClinica ADD COLUMN antecedentes TEXT NULL`);
  }
  if (!nombres.includes('observaciones')) {
    await pool.query(`ALTER TABLE HistoriaClinica ADD COLUMN observaciones TEXT NULL`);
  }
}

app.get('/api/historias', async (req, res) => {
  try {
    await asegurarColumnasHistoria();
    const [rows] = await pool.query(`
      SELECT p.idPersona AS idPaciente,
             p.codigoPaciente,
             pe.dni,
             pe.nombres,
             pe.apellidos,
             CONCAT(pe.nombres, ' ', pe.apellidos) AS nombreCompleto,
             pe.fechaNacimiento,
             pe.telefono,
             pe.correo,
             h.idHistoria,
             h.codigoHistoria,
             h.fechaApertura,
             h.grupoSanguineo,
             h.alergias,
             h.antecedentes,
             h.observaciones,
             COALESCE(h.estado, 'CREADA') AS estado
      FROM Paciente p
      INNER JOIN Persona pe ON p.idPersona = pe.idPersona
      LEFT JOIN HistoriaClinica h ON h.idPaciente = p.idPersona
      ORDER BY pe.apellidos, pe.nombres
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/historias/:idPaciente', async (req, res) => {
  try {
    await asegurarColumnasHistoria();
    const idPaciente = Number(req.params.idPaciente);
    const { grupoSanguineo, alergias, antecedentes, observaciones, estado } = req.body;

    const [existe] = await pool.query('SELECT idHistoria FROM HistoriaClinica WHERE idPaciente = ?', [idPaciente]);
    if (existe.length === 0) {
      const codigoHistoria = `HC-${String(idPaciente).padStart(6, '0')}`;
      await pool.query(
        `INSERT INTO HistoriaClinica (codigoHistoria, idPaciente, fechaApertura, grupoSanguineo, alergias, antecedentes, observaciones, estado)
         VALUES (?, ?, CURRENT_DATE, ?, ?, ?, ?, ?)`,
        [codigoHistoria, idPaciente, grupoSanguineo || null, alergias || null, antecedentes || null, observaciones || null, estado || 'ACTIVA']
      );
    } else {
      await pool.query(
        `UPDATE HistoriaClinica
         SET grupoSanguineo = ?,
             alergias = ?,
             antecedentes = ?,
             observaciones = ?,
             estado = COALESCE(?, estado)
         WHERE idPaciente = ?`,
        [grupoSanguineo || null, alergias || null, antecedentes || null, observaciones || null, estado || 'ACTIVA', idPaciente]
      );
    }
    res.json({ ok: true, idPaciente });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/notificaciones', async (req, res) => {
  try {
    const { idPersona, dni } = req.query;
    let sql = `
      SELECT n.idNotificacion,
             n.idPersona,
             n.idCita,
             n.titulo,
             n.mensaje,
             n.tipo,
             n.leida,
             n.fechaCreacion,
             p.dni,
             CONCAT(p.nombres, ' ', p.apellidos) AS nombreUsuario
      FROM Notificacion n
      INNER JOIN Persona p ON n.idPersona = p.idPersona
      WHERE 1=1
    `;
    const params = [];

    if (idPersona) {
      sql += ` AND n.idPersona = ?`;
      params.push(Number(idPersona));
    } else if (dni) {
      sql += ` AND p.dni = ?`;
      params.push(dni);
    }

    sql += ` ORDER BY n.fechaCreacion DESC, n.idNotificacion DESC`;

    const [rows] = await pool.query(sql, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/notificaciones/:id/leida', async (req, res) => {
  try {
    await pool.query(`UPDATE Notificacion SET leida = 1 WHERE idNotificacion = ?`, [Number(req.params.id)]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/pagos', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM Pago ORDER BY idPago DESC');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/pagos', async (req, res) => {
  try {
    const { idCita, monto, metodoPago, estado } = req.body;
    const [result] = await pool.query(
      `INSERT INTO Pago (idCita, monto, fechaPago, metodoPago, estado)
       VALUES (?, ?, NOW(), ?, ?)`,
      [idCita, monto, metodoPago || 'EFECTIVO', estado || 'COMPLETADO']
    );
    res.status(201).json({ idPago: result.insertId, ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
