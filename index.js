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

app.get('/api/medicos', async (req, res) => {
  try {
    const { especialidad, idSede } = req.query;
    let sql = `
      SELECT m.idPersona AS idMedico,
             pe.dni,
             pe.nombres,
             pe.apellidos,
             CONCAT(pe.nombres, ' ', pe.apellidos) AS nombreCompleto,
             m.numeroColegiatura,
             m.especialidad,
             m.idConsultorio,
             m.estadoDisponibilidad,
             c.numeroConsultorio,
             c.piso,
             c.idSede,
             s.nombre AS nombreSede
      FROM Medico m
      INNER JOIN Persona pe ON m.idPersona = pe.idPersona
      INNER JOIN PersonalClinica pc ON m.idPersona = pc.idPersona
      LEFT JOIN Consultorio c ON m.idConsultorio = c.idConsultorio
      LEFT JOIN SedeClinica s ON c.idSede = s.idSede
      WHERE pc.estadoLaboral = 'ACTIVO'
    `;
    const params = [];

    if (especialidad) {
      sql += ` AND LOWER(m.especialidad) = LOWER(?)`;
      params.push(especialidad);
    }

    if (idSede) {
      sql += ` AND c.idSede = ?`;
      params.push(Number(idSede));
    }

    sql += ` ORDER BY pe.apellidos, pe.nombres`;

    const [rows] = await pool.query(sql, params);
    res.json(rows);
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
             dh.idConsultorio,
             dh.fecha,
             dh.horaInicio,
             dh.horaFin,
             dh.estado,
             CONCAT(pe.nombres, ' ', pe.apellidos) AS nombreMedico,
             m.especialidad,
             c.numeroConsultorio,
             c.idSede,
             s.nombre AS nombreSede
      FROM DisponibilidadHorario dh
      LEFT JOIN Medico m ON dh.idMedico = m.idPersona
      LEFT JOIN Persona pe ON m.idPersona = pe.idPersona
      LEFT JOIN Consultorio c ON COALESCE(dh.idConsultorio, m.idConsultorio) = c.idConsultorio
      LEFT JOIN SedeClinica s ON c.idSede = s.idSede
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
      sql += ` AND c.idSede = ?`;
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
      contactoEmergencia
    } = req.body;

    await conn.beginTransaction();

    const [personaRes] = await conn.query(
      `INSERT INTO Persona (dni, nombres, apellidos, fechaNacimiento, telefono, correo, direccion)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [dni, nombres, apellidos, fechaNacimiento || null, telefono || null, correo || null, direccion || null]
    );

    const idPersona = personaRes.insertId;

    await conn.query(
      `INSERT INTO Paciente (idPersona, codigoPaciente, contactoEmergencia, estadoPaciente)
       VALUES (?, ?, ?, 'ACTIVO')`,
      [idPersona, codigoPaciente, contactoEmergencia || null]
    );

    const codigoHistoria = `HC-${String(idPersona).padStart(6, '0')}`;
    await conn.query(
      `INSERT INTO HistoriaClinica (codigoHistoria, idPaciente, fechaApertura, estado)
       VALUES (?, ?, CURRENT_DATE, 'CREADA')`,
      [codigoHistoria, idPersona]
    );

    await conn.commit();
    res.status(201).json({ idPersona, codigoPaciente, codigoHistoria });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

app.get('/api/citas', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM vw_ReporteCitasAdministrativo');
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

    const [citas] = await conn.query(`SELECT idDisponibilidad FROM CitaMedica WHERE idCita = ?`, [id]);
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

    await conn.commit();
    res.json({ idCita: Number(id), estado });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
