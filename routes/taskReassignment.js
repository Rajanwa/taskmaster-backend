import express from 'express';
import { switchCompanyDatabase } from '../middleware/companyAuth.js';
import authenticateToken from '../middleware/auth.js';

const router = express.Router();

// Apply middleware
router.use(switchCompanyDatabase);
router.use(authenticateToken);

// Get reassignment history for a task
router.get('/tasks/:taskId/reassignment-history', async (req, res) => {
  try {
    const { taskId } = req.params;
    
    const [history] = await req.companyPool.execute(`
      SELECT 
        rh.*,
        u1.name as reassigned_by_name,
        u2.name as old_assignee_name,
        u3.name as new_assignee_name
      FROM task_reassignment_history rh
      LEFT JOIN users u1 ON rh.reassigned_by = u1.id
      LEFT JOIN users u2 ON rh.old_assignee = u2.id
      LEFT JOIN users u3 ON rh.new_assignee = u3.id
      WHERE rh.task_id = ?
      ORDER BY rh.reassigned_at DESC
    `, [taskId]);
    
    res.json({
      success: true,
      data: history,
      total: history.length
    });
  } catch (error) {
    console.error('❌ Error fetching reassignment history:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch reassignment history'
    });
  }
});

// Get reassignment history for current user
router.get('/my-reassignments', async (req, res) => {
  try {
    const userId = req.user.id;
    
    const [reassignments] = await req.companyPool.execute(`
      SELECT 
        rh.*,
        t.title as task_title,
        t.description as task_description,
        u1.name as reassigned_by_name,
        u2.name as old_assignee_name,
        u3.name as new_assignee_name
      FROM task_reassignment_history rh
      LEFT JOIN tasks t ON rh.task_id = t.id
      LEFT JOIN users u1 ON rh.reassigned_by = u1.id
      LEFT JOIN users u2 ON rh.old_assignee = u2.id
      LEFT JOIN users u3 ON rh.new_assignee = u3.id
      WHERE rh.old_assignee = ? OR rh.new_assignee = ?
      ORDER BY rh.reassigned_at DESC
    `, [userId, userId]);
    
    res.json({
      success: true,
      data: reassignments,
      total: reassignments.length
    });
  } catch (error) {
    console.error('❌ Error fetching user reassignments:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch reassignment history'
    });
  }
});

// Reassign task - FIXED ENDPOINT
router.post('/tasks/:taskId/reassign', async (req, res) => {
  try {
    const { taskId } = req.params;
    const { newAssigneeId, reason } = req.body;
    const reassignedBy = req.user.id;

    console.log('🔄 Reassigning task:', { taskId, newAssigneeId, reason, reassignedBy });

    // Validate input
    if (!newAssigneeId) {
      return res.status(400).json({
        success: false,
        error: 'New assignee ID is required'
      });
    }

    if (!reason || reason.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Reason for reassignment is required'
      });
    }

    // Get the current task
    const [tasks] = await req.companyPool.execute(
      'SELECT * FROM tasks WHERE id = ?',
      [taskId]
    );

    if (tasks.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Task not found'
      });
    }

    const task = tasks[0];

    // Check if user has permission to reassign this task
    if (task.assignedTo !== reassignedBy && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        error: 'You can only reassign tasks assigned to you'
      });
    }

    // Check if new assignee exists
    const [newAssignee] = await req.companyPool.execute(
      'SELECT id, name FROM users WHERE id = ? AND status = "active"',
      [newAssigneeId]
    );

    if (newAssignee.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'New assignee not found or inactive'
      });
    }

    // Start transaction
    const connection = await req.companyPool.getConnection();
    await connection.beginTransaction();

    try {
      // Update the task
      await connection.execute(
        'UPDATE tasks SET assignedTo = ? WHERE id = ?',
        [newAssigneeId, taskId]
      );

      // Get old assignee name
      const [oldAssignee] = await connection.execute(
        'SELECT name FROM users WHERE id = ?',
        [task.assignedTo]
      );

      const oldAssigneeName = oldAssignee.length > 0 ? oldAssignee[0].name : 'Unknown';

      // Record in reassignment history
      await connection.execute(
        `INSERT INTO task_reassignment_history 
         (task_id, old_assignee, old_assignee_name, new_assignee, new_assignee_name, reassigned_by, reason) 
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          taskId,
          task.assignedTo,
          oldAssigneeName,
          newAssigneeId,
          newAssignee[0].name,
          reassignedBy,
          reason.trim()
        ]
      );

      await connection.commit();

      // Get updated task with user info
      const [updatedTasks] = await req.companyPool.execute(`
        SELECT t.*, u.name as assignedUserName 
        FROM tasks t 
        LEFT JOIN users u ON t.assignedTo = u.id 
        WHERE t.id = ?
      `, [taskId]);

      console.log('✅ Task reassigned successfully:', taskId);

      res.json({
        success: true,
        message: 'Task reassigned successfully',
        data: {
          task: updatedTasks[0],
          reassignment: {
            oldAssignee: task.assignedTo,
            newAssignee: newAssigneeId,
            reason: reason.trim(),
            reassignedBy: reassignedBy,
            reassignedAt: new Date().toISOString()
          }
        }
      });

    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }

  } catch (error) {
    console.error('❌ Error reassigning task:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to reassign task: ' + error.message
    });
  }
});

// Get tasks available for reassignment - FIXED ENDPOINT
router.get('/tasks/available-for-reassignment', async (req, res) => {
  try {
    const userId = req.user.id;
    
    console.log('📋 Fetching tasks available for reassignment for user:', userId);
    
    const [tasks] = await req.companyPool.execute(`
      SELECT 
        t.*,
        u.name as assignedUserName
      FROM tasks t 
      LEFT JOIN users u ON t.assignedTo = u.id 
      WHERE t.assignedTo = ? 
        AND t.status IN ('pending', 'in-progress')
      ORDER BY t.dueDate ASC
    `, [userId]);
    
    console.log(`✅ Found ${tasks.length} tasks available for reassignment`);
    
    res.json({
      success: true,
      data: tasks,
      total: tasks.length
    });
  } catch (error) {
    console.error('❌ Error fetching tasks for reassignment:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch tasks for reassignment'
    });
  }
});

export default router;