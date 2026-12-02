require('dotenv').config();
const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');

const app = express();
app.use(cors());
app.use(express.json());

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

app.get('/', (req, res) => {
  res.json({ ok: true, service: 'sietevidas-api' });
});

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, database: 'connected' });
  } catch (error) {
    res.status(500).json({ ok: false, error: error.message });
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
    if (rows.length === 0) {
      return res.status(401).json({ error: 'Credenciales inválidas' });
    }
    await pool.query('UPDATE UsuarioSistema SET ultimoAcceso = NOW() WHERE idUsuario = ?', [rows[0].idUsuario]);
    const user = rows[0];
    const rolNombre = user.idRol === 2 ? 'RECEPCION' : user.idRol === 3 ? 'MEDICO' : 'ADMIN';
    res.json({
      ...user,
      rol: rolNombre
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/sedes', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT idSede, codigoSede, nombre, direccion, telefono, estado
       FROM Sede
       WHERE estado = 'OPERATIVA'
       ORDER BY idSede ASC`
    );
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/sedes', async (req, res) => {
  try {
    const { codigoSede, nombre, direccion, telefono, estado } = req.body;
    const [result] = await pool.query(
      `INSERT INTO Sede (codigoSede, nombre, direccion, telefono, estado)
       VALUES (?, ?, ?, ?, ?)`,
      [codigoSede, nombre, direccion, telefono, estado || 'OPERATIVA']
    );
    res.status(201).json({ idSede: result.insertId, codigoSede, nombre, direccion, telefono, estado: estado || 'OPERATIVA' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/sedes/:id', async (req, res) => {
  try {
    const { nombre, direccion, telefono, estado } = req.body;
    await pool.query(
      `UPDATE Sede SET nombre = ?, direccion = ?, telefono = ?, estado = ? WHERE idSede = ?`,
      [nombre, direccion, telefono, estado || 'OPERATIVA', req.params.id]
    );
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/servicios', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT idServicio, codigoServicio, nombre, descripcion, precio, estado
       FROM ServicioMedico
       WHERE estado = 'DISPONIBLE'
       ORDER BY idServicio ASC`
    );
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/servicios', async (req, res) => {
  try {
    const { codigoServicio, nombre, descripcion, precio, estado } = req.body;
    const [result] = await pool.query(
      `INSERT INTO ServicioMedico (codigoServicio, nombre, descripcion, precio, estado)
       VALUES (?, ?, ?, ?, ?)`,
      [codigoServicio, nombre, descripcion || '', precio, estado || 'DISPONIBLE']
    );
    res.status(201).json({ idServicio: result.insertId, codigoServicio, nombre, descripcion, precio, estado: estado || 'DISPONIBLE' });
  } catch (error) {
    res.status(500).json({ error: error.message });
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
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/medicos', async (req, res) => {
  try {
    const { especialidad, idSede } = req.query;
    let sql = `
      SELECT m.idPersona AS idMedico, p.dni, p.nombres, p.apellidos,
             CONCAT(p.nombres, ' ', p.apellidos) AS nombreCompleto,
             m.numeroColegiatura, m.especialidad, m.idConsultorio,
             m.estadoDisponibilidad, c.numeroConsultorio, c.piso,
             s.idSede, s.nombre AS nombreSede
      FROM Medico m
      INNER JOIN Persona p ON m.idPersona = p.idPersona
      LEFT JOIN Consultorio c ON m.idConsultorio = c.idConsultorio
      LEFT JOIN Sede s ON c.idSede = s.idSede
      WHERE 1 = 1
    `;
    const params = [];
    if (especialidad) {
      sql += ' AND m.especialidad = ?';
      params.push(especialidad);
    }
    if (idSede) {
      sql += ' AND s.idSede = ?';
      params.push(idSede);
    }
    sql += ' ORDER BY p.apellidos ASC, p.nombres ASC';
    const [rows] = await pool.query(sql, params);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/disponibilidad', async (req, res) => {
  try {
    const { idMedico, idSede, especialidad, estado } = req.query;
    let sql = `
      SELECT d.idDisponibilidad, d.idMedico, d.idConsultorio,
             DATE_FORMAT(d.fecha, '%Y-%m-%d') AS fecha,
             d.horaInicio, d.horaFin, d.estado,
             CONCAT(p.nombres, ' ', p.apellidos) AS nombreMedico,
             m.especialidad, c.numeroConsultorio, s.idSede, s.nombre AS nombreSede
      FROM DisponibilidadHorario d
      INNER JOIN Medico m ON d.idMedico = m.idPersona
      INNER JOIN Persona p ON m.idPersona = p.idPersona
      LEFT JOIN Consultorio c ON d.idConsultorio = c.idConsultorio
      LEFT JOIN Sede s ON c.idSede = s.idSede
      WHERE 1 = 1
    `;
    const params = [];
    if (estado !== 'TODOS') {
      sql += ' AND d.estado = ?';
      params.push(estado || 'DISPONIBLE');
    }
    if (idMedico) {
      sql += ' AND d.idMedico = ?';
      params.push(idMedico);
    }
    if (idSede) {
      sql += ' AND s.idSede = ?';
      params.push(idSede);
    }
    if (especialidad) {
      sql += ' AND m.especialidad = ?';
      params.push(especialidad);
    }
    sql += ' ORDER BY d.fecha ASC, d.horaInicio ASC';
    const [rows] = await pool.query(sql, params);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/disponibilidad', async (req, res) => {
  try {
    const { idMedico, idConsultorio, fecha, horaInicio, horaFin, estado } = req.body;
    let consultorioFinal = idConsultorio;
    if (!consultorioFinal && idMedico) {
      const [med] = await pool.query('SELECT idConsultorio FROM Medico WHERE idPersona = ?', [idMedico]);
      if (med.length > 0) consultorioFinal = med[0].idConsultorio;
    }
    const [result] = await pool.query(
      `INSERT INTO DisponibilidadHorario (idMedico, idConsultorio, fecha, horaInicio, horaFin, estado)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [idMedico, consultorioFinal, fecha, horaInicio, horaFin, estado || 'DISPONIBLE']
    );
    res.status(201).json({ idDisponibilidad: result.insertId, ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/pacientes', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT p.idPersona, p.dni, p.nombres, p.apellidos, p.telefono, p.correo,
              pa.codigoPaciente, pa.estadoPaciente,
              hc.codigoHistoria, hc.grupoSanguineo, hc.alergias
       FROM Paciente pa
       INNER JOIN Persona p ON pa.idPersona = p.idPersona
       LEFT JOIN HistoriaClinica hc ON pa.idPersona = hc.idPaciente
       ORDER BY p.idPersona DESC`
    );
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/pacientes', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const { dni, nombres, apellidos, fechaNacimiento, telefono, correo, direccion, codigoPaciente, contactoEmergencia } = req.body;
    const [personaRes] = await conn.query(
      `INSERT INTO Persona (dni, nombres, apellidos, fechaNacimiento, telefono, correo, direccion)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [dni, nombres, apellidos, fechaNacimiento || '1995-01-01', telefono || '', correo || '', direccion || '']
    );
    const idPersona = personaRes.insertId;
    const codPac = codigoPaciente || `PAC-${String(idPersona).padStart(4, '0')}`;
    await conn.query(
      `INSERT INTO Paciente (idPersona, codigoPaciente, contactoEmergencia, estadoPaciente)
       VALUES (?, ?, ?, 'ACTIVO')`,
      [idPersona, codPac, contactoEmergencia || '']
    );
    const codHist = `HC-${String(idPersona).padStart(4, '0')}`;
    await conn.query(
      `INSERT INTO HistoriaClinica (idPaciente, codigoHistoria, fechaApertura)
       VALUES (?, ?, CURRENT_DATE)`,
      [idPersona, codHist]
    );
    await conn.commit();
    res.status(201).json({ idPersona, dni, nombres, apellidos, correo, codigoPaciente: codPac, codigoHistoria: codHist });
  } catch (error) {
    await conn.rollback();
    res.status(500).json({ error: error.message });
  } finally {
    conn.release();
  }
});

app.get('/api/citas', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM vw_ReporteCitasAdministrativo ORDER BY idCita DESC');
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/citas', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const { numeroCita, idPaciente, idServicio, idMedico, idDisponibilidad, canalSolicitud, observacion } = req.body;
    const numCitaFinal = numeroCita || `CIT-${Date.now()}`;
    const [result] = await conn.query(
      `INSERT INTO CitaMedica (numeroCita, idPaciente, idServicio, idMedico, idDisponibilidad, canalSolicitud, estado, observacion)
       VALUES (?, ?, ?, ?, ?, ?, 'SOLICITADA', ?)`,
      [numCitaFinal, idPaciente, idServicio, idMedico, idDisponibilidad, canalSolicitud || 'WEB', observacion || '']
    );
    if (idDisponibilidad) {
      await conn.query(
        `UPDATE DisponibilidadHorario SET estado = 'RESERVADO' WHERE idDisponibilidad = ?`,
        [idDisponibilidad]
      );
    }
    await conn.commit();
    res.status(201).json({
      idCita: result.insertId,
      numeroCita: numCitaFinal,
      estado: 'SOLICITADA'
    });
  } catch (error) {
    await conn.rollback();
    res.status(500).json({ error: error.message });
  } finally {
    conn.release();
  }
});

app.patch('/api/citas/:id/estado', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const { estado, motivoCancelacion } = req.body;
    const idCita = req.params.id;
    await conn.query(
      `UPDATE CitaMedica
       SET estado = ?,
           motivoCancelacion = COALESCE(?, motivoCancelacion)
       WHERE idCita = ?`,
      [estado, motivoCancelacion || null, idCita]
    );
    if (estado === 'CANCELADA') {
      const [citaRows] = await conn.query('SELECT idDisponibilidad FROM CitaMedica WHERE idCita = ?', [idCita]);
      if (citaRows.length > 0 && citaRows[0].idDisponibilidad) {
        await conn.query(
          `UPDATE DisponibilidadHorario SET estado = 'DISPONIBLE' WHERE idDisponibilidad = ?`,
          [citaRows[0].idDisponibilidad]
        );
      }
    }
    await conn.commit();
    res.json({ ok: true, idCita, estado });
  } catch (error) {
    await conn.rollback();
    res.status(500).json({ error: error.message });
  } finally {
    conn.release();
  }
});

app.get('/api/pagos', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM Pago ORDER BY idPago DESC');
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/pagos', async (req, res) => {
  try {
    const { idCita, monto, metodoPago, estadoPago } = req.body;
    const [result] = await pool.query(
      `INSERT INTO Pago (idCita, monto, fechaPago, metodoPago, estadoPago)
       VALUES (?, ?, NOW(), ?, ?)`,
      [idCita, monto, metodoPago || 'EFECTIVO', estadoPago || 'PAGADO']
    );
    res.status(201).json({ idPago: result.insertId, ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Servidor corriendo en puerto ${PORT}`);
});
