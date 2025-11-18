// back/routes/notes.js - UPDATED VERSION WITH USER FILTER
import express from 'express';
import { switchCompanyDatabase } from '../middleware/companyAuth.js';
import authenticateToken from '../middleware/auth.js';

const router = express.Router();

// Apply middleware
router.use(switchCompanyDatabase);
router.use(authenticateToken);

// Initialize notes table
const initializeNotesTable = async (pool) => {
  try {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS notes (
        id INT AUTO_INCREMENT PRIMARY KEY,
        party_name VARCHAR(255) NOT NULL,
        party_type ENUM('Rajan', 'Abhi', 'Chandu', 'Ranjeet', 'Others') NOT NULL,
        custom_party_name VARCHAR(255) NULL,
        note_type ENUM('Income Tax', 'GST', 'Books', 'Companies Act', 'Others') NOT NULL,
        custom_note_type VARCHAR(255) NULL,
        description TEXT NOT NULL,
        created_by INT NOT NULL,
        created_by_name VARCHAR(255) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_party_name (party_name),
        INDEX idx_note_type (note_type),
        INDEX idx_created_by (created_by),
        INDEX idx_created_at (created_at)
      )
    `);
    console.log('✅ Notes table initialized/verified');
  } catch (error) {
    console.error('❌ Error initializing notes table:', error);
    throw error;
  }
};

// Get all notes with filtering - UPDATED: Added view_type filter
router.get('/', async (req, res) => {
  try {
    const { party_name, note_type, start_date, end_date, view_type = 'all' } = req.query;
    
    let query = `
      SELECT n.*, u.name as created_by_name 
      FROM notes n 
      LEFT JOIN users u ON n.created_by = u.id 
      WHERE 1=1
    `;
    const params = [];

    // Filter by view type: 'my' for user's own notes, 'all' for all notes
    if (view_type === 'my' && req.user.role !== 'admin') {
      query += ' AND n.created_by = ?';
      params.push(req.user.id);
    }
    // For admin, view_type doesn't matter as they always see all notes

    if (party_name && party_name !== 'all') {
      query += ' AND n.party_name = ?';
      params.push(party_name);
    }

    if (note_type && note_type !== 'all') {
      query += ' AND n.note_type = ?';
      params.push(note_type);
    }

    if (start_date) {
      query += ' AND DATE(n.created_at) >= ?';
      params.push(start_date);
    }

    if (end_date) {
      query += ' AND DATE(n.created_at) <= ?';
      params.push(end_date);
    }

    query += ' ORDER BY n.created_at DESC';

    const [notes] = await req.companyPool.execute(query, params);
    
    res.json({
      success: true,
      data: notes,
      total: notes.length,
      view_type: view_type
    });
  } catch (error) {
    console.error('❌ Error fetching notes:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch notes'
    });
  }
});

// Get notes by party name - UPDATED: Added view_type filter
router.get('/party/:party_name', async (req, res) => {
  try {
    const { party_name } = req.params;
    const { view_type = 'all' } = req.query;
    
    let query = `
      SELECT n.*, u.name as created_by_name 
      FROM notes n 
      LEFT JOIN users u ON n.created_by = u.id 
      WHERE n.party_name = ?
    `;
    const params = [party_name];

    // Filter by view type
    if (view_type === 'my' && req.user.role !== 'admin') {
      query += ' AND n.created_by = ?';
      params.push(req.user.id);
    }

    query += ' ORDER BY n.created_at DESC';

    const [notes] = await req.companyPool.execute(query, params);
    
    res.json({
      success: true,
      data: notes,
      total: notes.length,
      view_type: view_type
    });
  } catch (error) {
    console.error('❌ Error fetching notes by party:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch notes for this party'
    });
  }
});

// Get available party names - UPDATED: Added view_type filter
router.get('/parties', async (req, res) => {
  try {
    const { view_type = 'all' } = req.query;
    
    let query = `
      SELECT DISTINCT 
        party_name,
        CASE 
          WHEN party_type = 'Others' THEN custom_party_name 
          ELSE party_name 
        END as display_name
      FROM notes 
    `;
    const params = [];

    // Filter by view type
    if (view_type === 'my' && req.user.role !== 'admin') {
      query += ' WHERE created_by = ?';
      params.push(req.user.id);
    }

    query += ' ORDER BY display_name';

    const [parties] = await req.companyPool.execute(query, params);
    
    res.json({
      success: true,
      data: parties,
      view_type: view_type
    });
  } catch (error) {
    console.error('❌ Error fetching parties:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch parties'
    });
  }
});

// Create new note
router.post('/', async (req, res) => {
  try {
    await initializeNotesTable(req.companyPool);
    
    const {
      party_type,
      custom_party_name,
      note_type,
      custom_note_type,
      description
    } = req.body;

    // Validate required fields
    if (!party_type || !note_type || !description) {
      return res.status(400).json({
        success: false,
        error: 'Party type, note type, and description are required'
      });
    }

    // Determine party name
    const party_name = party_type === 'Others' ? custom_party_name : party_type;
    
    if (!party_name) {
      return res.status(400).json({
        success: false,
        error: 'Party name is required when selecting Others'
      });
    }

    // Determine final note type
    const final_note_type = note_type === 'Others' ? custom_note_type : note_type;
    
    if (!final_note_type) {
      return res.status(400).json({
        success: false,
        error: 'Note type is required when selecting Others'
      });
    }

    const [result] = await req.companyPool.execute(
      `INSERT INTO notes 
       (party_name, party_type, custom_party_name, note_type, custom_note_type, description, created_by, created_by_name) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        party_name,
        party_type,
        custom_party_name || null,
        note_type,
        custom_note_type || null,
        description,
        req.user.id,
        req.user.name
      ]
    );

    // Fetch the created note with user info
    const [notes] = await req.companyPool.execute(
      `SELECT n.*, u.name as created_by_name 
       FROM notes n 
       LEFT JOIN users u ON n.created_by = u.id 
       WHERE n.id = ?`,
      [result.insertId]
    );

    res.status(201).json({
      success: true,
      message: 'Note created successfully',
      data: notes[0]
    });
  } catch (error) {
    console.error('❌ Error creating note:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to create note: ' + error.message
    });
  }
});

// Update note - Both users and admins can update any note
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      party_type,
      custom_party_name,
      note_type,
      custom_note_type,
      description
    } = req.body;

    // Validate required fields
    if (!party_type || !note_type || !description) {
      return res.status(400).json({
        success: false,
        error: 'Party type, note type, and description are required'
      });
    }

    // Determine party name
    const party_name = party_type === 'Others' ? custom_party_name : party_type;
    
    if (!party_name) {
      return res.status(400).json({
        success: false,
        error: 'Party name is required when selecting Others'
      });
    }

    // Determine final note type
    const final_note_type = note_type === 'Others' ? custom_note_type : note_type;
    
    if (!final_note_type) {
      return res.status(400).json({
        success: false,
        error: 'Note type is required when selecting Others'
      });
    }

    // Check if note exists
    const [existingNotes] = await req.companyPool.execute(
      'SELECT * FROM notes WHERE id = ?',
      [id]
    );

    if (existingNotes.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Note not found'
      });
    }

    // Both users and admins can update any note - no permission check needed
    await req.companyPool.execute(
      `UPDATE notes SET 
        party_name = ?, 
        party_type = ?, 
        custom_party_name = ?, 
        note_type = ?, 
        custom_note_type = ?, 
        description = ?,
        updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        party_name,
        party_type,
        custom_party_name || null,
        note_type,
        custom_note_type || null,
        description,
        id
      ]
    );

    // Fetch the updated note
    const [notes] = await req.companyPool.execute(
      `SELECT n.*, u.name as created_by_name 
       FROM notes n 
       LEFT JOIN users u ON n.created_by = u.id 
       WHERE n.id = ?`,
      [id]
    );

    res.json({
      success: true,
      message: 'Note updated successfully',
      data: notes[0]
    });
  } catch (error) {
    console.error('❌ Error updating note:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update note: ' + error.message
    });
  }
});

// Delete note - Only admins can delete notes
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    // Check if user is admin
    if (req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        error: 'Only administrators can delete notes'
      });
    }

    // Check if note exists
    const [existingNotes] = await req.companyPool.execute(
      'SELECT * FROM notes WHERE id = ?',
      [id]
    );

    if (existingNotes.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Note not found'
      });
    }

    await req.companyPool.execute('DELETE FROM notes WHERE id = ?', [id]);

    res.json({
      success: true,
      message: 'Note deleted successfully'
    });
  } catch (error) {
    console.error('❌ Error deleting note:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to delete note'
    });
  }
});

// Admin: Get all notes (admin can see all users' notes)
router.get('/admin/all', async (req, res) => {
  try {
    // Only admin can access this endpoint
    if (req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        error: 'Only administrators can access all notes'
      });
    }

    const { party_name, note_type, start_date, end_date, user_id } = req.query;
    
    let query = `
      SELECT n.*, u.name as created_by_name 
      FROM notes n 
      LEFT JOIN users u ON n.created_by = u.id 
      WHERE 1=1
    `;
    const params = [];

    if (party_name && party_name !== 'all') {
      query += ' AND n.party_name = ?';
      params.push(party_name);
    }

    if (note_type && note_type !== 'all') {
      query += ' AND n.note_type = ?';
      params.push(note_type);
    }

    if (user_id && user_id !== 'all') {
      query += ' AND n.created_by = ?';
      params.push(user_id);
    }

    if (start_date) {
      query += ' AND DATE(n.created_at) >= ?';
      params.push(start_date);
    }

    if (end_date) {
      query += ' AND DATE(n.created_at) <= ?';
      params.push(end_date);
    }

    query += ' ORDER BY n.created_at DESC';

    const [notes] = await req.companyPool.execute(query, params);
    
    res.json({
      success: true,
      data: notes,
      total: notes.length
    });
  } catch (error) {
    console.error('❌ Error fetching all notes:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch notes'
    });
  }
});

export default router;


// npm install