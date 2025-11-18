// back/routes/api.js - COMPLETE UPDATED VERSION
import express from 'express';
import { switchCompanyDatabase } from '../middleware/companyAuth.js';
import authenticateToken from '../middleware/auth.js';
import { misReminderService } from '../services/misReminderService.js';


const router = express.Router();

// Apply middleware
router.use(switchCompanyDatabase);
router.use(authenticateToken);

// Frequency options - UPDATED WITH MINUTELY AND HOURLY
const frequencyOptions = ['one_time', 'minutely', 'hourly', 'daily', 'weekly', 'monthly', 'half_year', 'yearly'];

// Validation middleware for tasks
const validateTaskFrequency = (req, res, next) => {
  const { frequency = 'one_time' } = req.body;
  
  console.log('🔍 Frequency validation check:', {
    receivedFrequency: frequency,
    type: typeof frequency,
    validOptions: frequencyOptions,
    isIncluded: frequencyOptions.includes(frequency)
  });
  
  if (frequency && !frequencyOptions.includes(frequency)) {
    console.log('❌ Frequency validation failed:', {
      received: frequency,
      validOptions: frequencyOptions
    });
    
    return res.status(400).json({ 
      error: 'Invalid frequency value',
      received: frequency,
      validOptions: frequencyOptions 
    });
  }
  
  console.log('✅ Frequency validation passed:', frequency);
  next();
};

// Calculate next occurrence function - FIXED DATE HANDLING
const calculateNextOccurrence = (frequency, currentDate = new Date()) => {
  const date = new Date(currentDate);
  
  // If it's a string date without time, set to start of day
  if (typeof currentDate === 'string' && !currentDate.includes('T')) {
    date.setHours(0, 0, 0, 0);
  }
  
  switch (frequency) {
    case 'minutely':
      date.setMinutes(date.getMinutes() + 1);
      break;
    case 'hourly':
      date.setHours(date.getHours() + 1);
      break;
    case 'daily':
      date.setDate(date.getDate() + 1);
      break;
    case 'weekly':
      date.setDate(date.getDate() + 7);
      break;
    case 'monthly':
      date.setMonth(date.getMonth() + 1);
      break;
    case 'half_year':
      date.setMonth(date.getMonth() + 6);
      break;
    case 'yearly':
      date.setFullYear(date.getFullYear() + 1);
      break;
    default:
      return null; // one_time tasks don't have next occurrence
  }
  
  return date.toISOString().split('T')[0]; // Return only date part
};

// Format date for MySQL
const formatDateForMySQL = (dateString) => {
  if (!dateString) return null;
  
  // If it's already in YYYY-MM-DD format, return as is
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
    return dateString;
  }
  
  // If it's an ISO string, extract just the date part
  if (dateString.includes('T')) {
    return dateString.split('T')[0];
  }
  
  // Try to parse and format the date
  try {
    const date = new Date(dateString);
    return date.toISOString().split('T')[0];
  } catch (error) {
    console.error('Error formatting date:', error);
    return null;
  }
};

// Get all tasks
router.get('/tasks', async (req, res) => {
  try {
    console.log('📋 Fetching all tasks...');
    
    const [tasks] = await req.companyPool.execute(`
      SELECT t.*, u.name as assignedUserName 
      FROM tasks t 
      LEFT JOIN users u ON t.assignedTo = u.id 
      ORDER BY t.createdAt DESC
    `);
    
    console.log(`✅ Found ${tasks.length} tasks`);
    res.json(tasks);
  } catch (error) {
    console.error('❌ Error fetching tasks:', error);
    res.status(500).json({ error: 'Failed to fetch tasks' });
  }
});

router.post('/mis-reminders/send-now', authenticateToken, async (req, res) => {
  try {
    // Only admin can trigger manual reminders
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Only administrators can send MIS reminders' });
    }

    console.log('🔄 Manual MIS reminder trigger by admin');
    const result = await misReminderService.sendMISReminders();

    res.json({
      message: 'MIS reminders sent manually',
      result: result,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('❌ Error sending MIS reminders:', error);
    res.status(500).json({ 
      error: 'Failed to send MIS reminders',
      details: error.message 
    });
  }
});

router.post('/mis-reminders/test', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Only administrators can test MIS reminders' });
    }

    const { companyDatabase, testPhoneNumber } = req.body;
    
    const result = await misReminderService.testMISReminder(
      companyDatabase || req.companyDatabase, 
      testPhoneNumber
    );

    res.json({
      message: 'MIS reminder test completed',
      testResult: result,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('❌ Error testing MIS reminder:', error);
    res.status(500).json({ 
      error: 'Failed to test MIS reminder',
      details: error.message 
    });
  }
});

router.get('/mis-reminders/status', authenticateToken, async (req, res) => {
  try {
    const companyDatabase = req.companyDatabase;
    const usersWithoutMIS = await misReminderService.getUsersWithoutMIS(companyDatabase);

    res.json({
      company: companyDatabase,
      usersWithoutMIS: usersWithoutMIS.length,
      users: usersWithoutMIS.map(user => ({
        id: user.id,
        name: user.name,
        mobile: user.mobile
      })),
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('❌ Error getting MIS reminder status:', error);
    res.status(500).json({ 
      error: 'Failed to get MIS reminder status',
      details: error.message 
    });
  }
});



// Add this route to allow users to assign tasks to others
router.post('/tasks/assign', authenticateToken, async (req, res) => {
  try {
    const {
      title,
      description,
      assignedTo,
      priority = 'medium',
      dueDate,
      frequency = 'one_time'
    } = req.body;

    const currentUser = req.user;

    console.log('👤 User assigning task:', {
      assignedBy: currentUser.name,
      assignedTo: assignedTo,
      title: title
    });

    // Validate required fields
    if (!title || !description || !assignedTo || !dueDate) {
      return res.status(400).json({ 
        error: 'Missing required fields: title, description, assignedTo, dueDate' 
      });
    }

    // Format the dueDate for MySQL
    const formattedDueDate = formatDateForMySQL(dueDate);
    
    if (!formattedDueDate) {
      return res.status(400).json({ error: 'Invalid due date format' });
    }

    // Verify that assignedTo user exists and is active
    const [users] = await req.companyPool.execute(
      'SELECT id, name, status FROM users WHERE id = ? AND status = "active"',
      [assignedTo]
    );

    if (users.length === 0) {
      return res.status(400).json({ error: 'Assigned user not found or inactive' });
    }

    const assignedUser = users[0];

    // Calculate next occurrence for recurring tasks
    let next_occurrence = null;
    const actualIsRecurring = frequency !== 'one_time';
    if (actualIsRecurring) {
      next_occurrence = calculateNextOccurrence(frequency, formattedDueDate);
    }

    // Create the task
    const [result] = await req.companyPool.execute(
      `INSERT INTO tasks (
        title, description, assignedTo, assignedBy, assignedByName, 
        priority, status, dueDate, frequency, next_occurrence, is_recurring
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        title,
        description,
        assignedTo,
        currentUser.id,
        currentUser.name,
        priority,
        'pending',
        formattedDueDate,
        frequency,
        next_occurrence,
        actualIsRecurring
      ]
    );

    console.log(`✅ Task assigned successfully: ${result.insertId} by user ${currentUser.name}`);

    // Fetch the created task with user info
    const [tasks] = await req.companyPool.execute(
      `SELECT t.*, u.name as assignedUserName 
       FROM tasks t 
       LEFT JOIN users u ON t.assignedTo = u.id 
       WHERE t.id = ?`,
      [result.insertId]
    );

    res.status(201).json({
      message: 'Task assigned successfully',
      task: tasks[0]
    });

  } catch (error) {
    console.error('❌ Error assigning task:', error);
    res.status(500).json({ 
      error: 'Failed to assign task: ' + error.message,
      details: error.code
    });
  }
});

// Add this route to get tasks assigned by current user
router.get('/tasks/assigned-by-me', authenticateToken, async (req, res) => {
  try {
    const currentUser = req.user;
    
    console.log(`📋 Fetching tasks assigned by user: ${currentUser.name}`);

    const [tasks] = await req.companyPool.execute(
      `SELECT t.*, u.name as assignedUserName 
       FROM tasks t 
       LEFT JOIN users u ON t.assignedTo = u.id 
       WHERE t.assignedBy = ? 
       ORDER BY t.createdAt DESC`,
      [currentUser.id]
    );

    console.log(`✅ Found ${tasks.length} tasks assigned by user ${currentUser.name}`);
    res.json(tasks);
  } catch (error) {
    console.error('❌ Error fetching tasks assigned by user:', error);
    res.status(500).json({ error: 'Failed to fetch assigned tasks' });
  }
});


// Get tasks by user - FIXED QUERY TO SHOW ALL TASKS INCLUDING COMPLETED RECURRING
// Update the existing getTasksByUser function in back/routes/api.js

// Get tasks by user - UPDATED TO INCLUDE USER-ASSIGNED TASKS
router.get('/tasks/user/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    console.log(`📋 Fetching tasks for user: ${userId}`);
    
    const [tasks] = await req.companyPool.execute(
      `SELECT t.*, u.name as assignedUserName 
       FROM tasks t 
       LEFT JOIN users u ON t.assignedTo = u.id 
       WHERE t.assignedTo = ? 
       ORDER BY 
         CASE 
           WHEN t.status = 'pending' THEN 1
           WHEN t.status = 'in-progress' THEN 2
           WHEN t.status = 'completed' THEN 3
         END,
         t.dueDate ASC`,
      [userId]
    );
    
    console.log(`✅ Found ${tasks.length} tasks for user ${userId}`);
    res.json(tasks);
  } catch (error) {
    console.error('❌ Error fetching user tasks:', error);
    res.status(500).json({ error: 'Failed to fetch user tasks' });
  }
});

// Remove or comment out the separate endpoint for user-assigned tasks
// since they will now appear in the main tasks list
/*
router.get('/user-tasks/assigned-to-me', async (req, res) => {
  try {
    const assignedTo = req.user.id;
    
    console.log(`📋 Fetching tasks assigned to user: ${assignedTo}`);

    // Get tasks assigned to this user by other users (not admin/system)
    const [tasks] = await req.companyPool.execute(`
      SELECT t.*, u.name as assignedUserName, u2.name as assignedByUserName
      FROM tasks t 
      LEFT JOIN users u ON t.assignedTo = u.id 
      LEFT JOIN users u2 ON t.assignedBy = u2.id 
      WHERE t.assignedTo = ? AND t.created_by_user = true
      ORDER BY t.createdAt DESC
    `, [assignedTo]);

    console.log(`✅ Found ${tasks.length} tasks assigned to user by other users`);

    res.json({
      success: true,
      tasks: tasks
    });

  } catch (error) {
    console.error('❌ Error fetching tasks assigned to user:', error);
    res.status(500).json({ 
      success: false,
      error: 'Failed to fetch assigned tasks',
      details: error.message 
    });
  }
});
*/
// Create or update task - FIXED RECURRING TASK HANDLING
// In back/routes/api.js - ENHANCED TASK CREATION FOR RECURRING TASKS
// Create new task - FIXED RECURRING TASK HANDLING
router.post('/tasks', validateTaskFrequency, async (req, res) => {
  try {
    const { 
      id, 
      title, 
      description, 
      assignedTo, 
      assignedBy, 
      assignedByName, 
      priority = 'medium', 
      status = 'pending', 
      dueDate, 
      frequency = 'one_time',
      is_recurring = false,
      parent_task_id = null
    } = req.body;

    console.log('💾 Saving task - Raw dueDate:', dueDate);

    // Format the dueDate for MySQL
    const formattedDueDate = formatDateForMySQL(dueDate);
    
    if (!formattedDueDate) {
      return res.status(400).json({ error: 'Invalid due date format' });
    }

    console.log('💾 Saving task - Formatted dueDate:', formattedDueDate);

    // Validate required fields
    if (!title || !description || !assignedTo || !formattedDueDate) {
      return res.status(400).json({ error: 'Missing required fields: title, description, assignedTo, dueDate' });
    }

    // Ensure frequency has a proper default
    const actualFrequency = frequency || 'one_time';
    const actualIsRecurring = actualFrequency !== 'one_time';

    // Calculate next occurrence for recurring tasks
    let next_occurrence = null;
    if (actualIsRecurring) {
      next_occurrence = calculateNextOccurrence(actualFrequency, formattedDueDate);
      console.log('📅 Calculated next occurrence:', next_occurrence);
    }

    if (id && id !== '') {
      // Update existing task
      console.log(`🔄 Updating task: ${id}`);
      
      await req.companyPool.execute(
        `UPDATE tasks SET 
          title = ?, description = ?, assignedTo = ?, priority = ?, status = ?, 
          dueDate = ?, frequency = ?, next_occurrence = ?, is_recurring = ?, parent_task_id = ?
         WHERE id = ?`,
        [
          title, description, assignedTo, priority, status,
          formattedDueDate, actualFrequency, next_occurrence, actualIsRecurring, parent_task_id,
          id
        ]
      );
      
      console.log(`✅ Task updated: ${id}`);
      res.json({ id, message: 'Task updated successfully' });
    } else {
      // Create new task - FIXED: Only create ONE task entry
      console.log('🆕 Creating new task');
      
      // For recurring tasks, set parent_task_id to null initially
      let parentId = parent_task_id;
      let isRecurringParent = false;

      if (actualIsRecurring && !parent_task_id) {
        // This is a parent recurring task
        isRecurringParent = true;
        parentId = null; // Will be set to self after insert
      }

      const [result] = await req.companyPool.execute(
        `INSERT INTO tasks (
          title, description, assignedTo, assignedBy, assignedByName, 
          priority, status, dueDate, frequency, next_occurrence, is_recurring, parent_task_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          title, description, assignedTo, assignedBy, assignedByName,
          priority, status, formattedDueDate, actualFrequency, next_occurrence, actualIsRecurring, parentId
        ]
      );

      const taskId = result.insertId;

      // If this is a recurring parent task, update the parent_task_id to self
      if (isRecurringParent) {
        await req.companyPool.execute(
          'UPDATE tasks SET parent_task_id = ? WHERE id = ?',
          [taskId, taskId]
        );
        
        console.log(`✅ Recurring parent task created with self-reference: ${taskId}`);
        
        // DON'T create first instance immediately - let the scheduler handle it
        // The first instance will be created when the next occurrence date arrives
        console.log(`⏰ First instance will be generated automatically on: ${formattedDueDate}`);
      }

      console.log(`✅ Task created: ${taskId}`);
      res.json({ 
        id: taskId, 
        message: 'Task created successfully',
        isRecurring: actualIsRecurring,
        isParent: isRecurringParent
      });
    }
  } catch (error) {
    console.error('❌ Error saving task:', error);
    res.status(500).json({ 
      error: 'Failed to save task: ' + error.message,
      details: error.code,
      sqlMessage: error.sqlMessage
    });
  }
});

// Complete task and handle recurring task generation - FIXED VERSION
// In back/routes/api.js - ENHANCED TASK COMPLETION WITH AUTOMATIC GENERATION
// In back/routes/api.js - SIMPLIFIED TASK COMPLETION (No auto-generation on completion)
router.put('/tasks/:id/complete', async (req, res) => {
  try {
    const { id } = req.params;
    const { completedBy } = req.body;

    console.log(`✅ Completing task: ${id}`);

    // Get the task first
    const [tasks] = await req.companyPool.execute(
      'SELECT * FROM tasks WHERE id = ?',
      [id]
    );

    if (tasks.length === 0) {
      return res.status(404).json({ error: 'Task not found' });
    }

    const task = tasks[0];

    // Update task status to completed
    await req.companyPool.execute(
      'UPDATE tasks SET status = "completed", completedAt = NOW() WHERE id = ?',
      [id]
    );

    console.log(`✅ Task ${id} marked as completed`);

    res.json({ 
      message: 'Task completed successfully',
      // No automatic generation here - let scheduler handle it based on frequency
    });

  } catch (error) {
    console.error('❌ Error completing task:', error);
    res.status(500).json({ 
      error: 'Failed to complete task: ' + error.message
    });
  }
});



// In back/routes/api.js - ADD THESE DEBUG ENDPOINTS
// Debug endpoint to check task structure
router.get('/debug/task-structure', async (req, res) => {
  try {
    const [tasks] = await req.companyPool.execute(`
      SELECT 
        id,
        title,
        frequency,
        is_recurring,
        parent_task_id,
        next_occurrence,
        dueDate,
        status
      FROM tasks 
      ORDER BY id
    `);
    
    res.json({
      totalTasks: tasks.length,
      tasks: tasks
    });
  } catch (error) {
    console.error('Error fetching task structure:', error);
    res.status(500).json({ error: 'Failed to fetch task structure' });
  }
});


// Stop a recurring task

// Stop a recurring task (admin only)
router.put('/tasks/:id/stop-recurring', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const companyDatabase = req.companyDatabase;
    
    // Check if user is admin
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Only administrators can stop recurring tasks' });
    }
    
    const success = await taskScheduler.stopRecurringTask(id, companyDatabase);
    
    if (success) {
      res.json({ message: 'Recurring task stopped successfully' });
    } else {
      res.status(500).json({ error: 'Failed to stop recurring task' });
    }
  } catch (error) {
    console.error('Error stopping recurring task:', error);
    res.status(500).json({ error: 'Failed to stop recurring task' });
  }
});

// Start a recurring task (admin only)
router.put('/tasks/:id/start-recurring', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const companyDatabase = req.companyDatabase;
    
    // Check if user is admin
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Only administrators can start recurring tasks' });
    }
    
    const success = await taskScheduler.startRecurringTask(id, companyDatabase);
    
    if (success) {
      res.json({ message: 'Recurring task started successfully' });
    } else {
      res.status(500).json({ error: 'Failed to start recurring task' });
    }
  } catch (error) {
    console.error('Error starting recurring task:', error);
    res.status(500).json({ error: 'Failed to start recurring task' });
  }
});


// Fix recurring task structure
router.put('/tasks/:id/fix-recurring', async (req, res) => {
  try {
    const { id } = req.params;
    
    // Make sure the task is properly set up as a recurring parent
    await req.companyPool.execute(
      'UPDATE tasks SET is_recurring = true, parent_task_id = ? WHERE id = ?',
      [id, id]
    );
    
    // Set next_occurrence to today if null
    const today = new Date().toISOString().split('T')[0];
    await req.companyPool.execute(
      'UPDATE tasks SET next_occurrence = ? WHERE id = ? AND next_occurrence IS NULL',
      [today, id]
    );
    
    res.json({ 
      message: 'Task fixed as recurring parent',
      taskId: id
    });
    
  } catch (error) {
    console.error('Error fixing task:', error);
    res.status(500).json({ error: 'Failed to fix task' });
  }
});


// Cleanup orphaned tasks (admin only)
router.post('/tasks/cleanup-orphaned', authenticateToken, async (req, res) => {
  try {
    const companyDatabase = req.companyDatabase;
    
    // Check if user is admin
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Only administrators can cleanup orphaned tasks' });
    }
    
    const cleanedCount = await taskScheduler.cleanupOrphanedTasks(companyDatabase);
    
    res.json({ 
      message: `Cleaned up ${cleanedCount} orphaned tasks successfully`,
      cleanedCount 
    });
  } catch (error) {
    console.error('Error cleaning up orphaned tasks:', error);
    res.status(500).json({ error: 'Failed to cleanup orphaned tasks' });
  }
});


// Create a test minutely task
router.post('/test-minutely-task', async (req, res) => {
  try {
    const { assignedTo = '3', assignedBy = '2', assignedByName = 'Rajan' } = req.body;
    const today = new Date().toISOString().split('T')[0];
    
    // Create parent recurring task
    const [result] = await req.companyPool.execute(
      `INSERT INTO tasks (
        title, description, assignedTo, assignedBy, assignedByName,
        priority, status, dueDate, frequency, is_recurring, parent_task_id, next_occurrence
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'Test Minutely Task',
        'This is a test minutely recurring task',
        assignedTo,
        assignedBy,
        assignedByName,
        'medium',
        'pending',
        today,
        'minutely',
        true,
        null, // Will be set to self after insert
        today
      ]
    );
    
    const taskId = result.insertId;
    
    // Set parent_task_id to self
    await req.companyPool.execute(
      'UPDATE tasks SET parent_task_id = ? WHERE id = ?',
      [taskId, taskId]
    );
    
    // Create first instance immediately
    const [instanceResult] = await req.companyPool.execute(
      `INSERT INTO tasks (
        title, description, assignedTo, assignedBy, assignedByName,
        priority, status, dueDate, frequency, is_recurring, parent_task_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'Test Minutely Task',
        'This is a test minutely recurring task',
        assignedTo,
        assignedBy,
        assignedByName,
        'medium',
        'pending',
        today,
        'minutely',
        true,
        taskId
      ]
    );
    
    res.json({
      message: 'Test minutely task created successfully',
      parentTaskId: taskId,
      firstInstanceId: instanceResult.insertId
    });
    
  } catch (error) {
    console.error('Error creating test task:', error);
    res.status(500).json({ error: 'Failed to create test task' });
  }
});



// Update task
router.put('/tasks/:id', validateTaskFrequency, async (req, res) => {
  try {
    const { id } = req.params;
    const { 
      title, description, assignedTo, priority, status, dueDate, frequency = 'one_time' 
    } = req.body;

    console.log(`🔄 Updating task ${id}:`, { frequency, status, rawDueDate: dueDate });

    // Format the dueDate for MySQL
    const formattedDueDate = formatDateForMySQL(dueDate);
    
    if (!formattedDueDate) {
      return res.status(400).json({ error: 'Invalid due date format' });
    }

    console.log(`🔄 Updating task ${id} - Formatted dueDate:`, formattedDueDate);

    // Calculate next occurrence for recurring tasks
    let next_occurrence = null;
    if (frequency !== 'one_time') {
      next_occurrence = calculateNextOccurrence(frequency, formattedDueDate);
    }

    await req.companyPool.execute(
      `UPDATE tasks SET 
        title = ?, description = ?, assignedTo = ?, priority = ?, status = ?, 
        dueDate = ?, frequency = ?, next_occurrence = ?, is_recurring = ?
       WHERE id = ?`,
      [
        title, description, assignedTo, priority, status,
        formattedDueDate, frequency, next_occurrence, frequency !== 'one_time',
        id
      ]
    );

    console.log(`✅ Task ${id} updated successfully`);
    res.json({ message: 'Task updated successfully' });
  } catch (error) {
    console.error('❌ Error updating task:', error);
    res.status(500).json({ 
      error: 'Failed to update task: ' + error.message,
      sqlMessage: error.sqlMessage
    });
  }
});

// Delete task
router.delete('/tasks/:id', async (req, res) => {
  try {
    const { id } = req.params;
    console.log(`🗑️ Deleting task: ${id}`);
    
    await req.companyPool.execute('DELETE FROM tasks WHERE id = ?', [id]);
    
    console.log(`✅ Task ${id} deleted successfully`);
    res.json({ message: 'Task deleted successfully' });
  } catch (error) {
    console.error('❌ Error deleting task:', error);
    res.status(500).json({ error: 'Failed to delete task' });
  }
});

// Get tasks by frequency
router.get('/tasks/frequency/:frequency', async (req, res) => {
  try {
    const { frequency } = req.params;
    
    if (!frequencyOptions.includes(frequency)) {
      return res.status(400).json({ 
        error: 'Invalid frequency value',
        validOptions: frequencyOptions 
      });
    }
    
    const [tasks] = await req.companyPool.execute(
      `SELECT t.*, u.name as assignedUserName 
       FROM tasks t 
       LEFT JOIN users u ON t.assignedTo = u.id 
       WHERE t.frequency = ? 
       ORDER BY t.dueDate ASC`,
      [frequency]
    );
    
    res.json(tasks);
  } catch (error) {
    console.error('❌ Error fetching tasks by frequency:', error);
    res.status(500).json({ error: 'Failed to fetch tasks by frequency' });
  }
});

// Manual recurring task generation
router.post('/tasks/generate-recurring', async (req, res) => {
  try {
    console.log('🔄 Manually generating recurring tasks...');
    
    // This would trigger the task scheduler
    // For now, return success message
    res.json({ 
      message: 'Recurring task generation triggered',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('❌ Error generating recurring tasks:', error);
    res.status(500).json({ error: 'Failed to generate recurring tasks' });
  }
});

// Debug endpoints for recurring tasks
router.get('/debug/recurring-tasks', async (req, res) => {
  try {
    const [tasks] = await req.companyPool.execute(`
      SELECT 
        id,
        title,
        frequency,
        is_recurring,
        parent_task_id,
        next_occurrence,
        dueDate,
        status,
        assignedTo
      FROM tasks 
      WHERE is_recurring = true
      ORDER BY parent_task_id, id
    `);
    
    res.json({
      totalRecurringTasks: tasks.length,
      tasks: tasks
    });
  } catch (error) {
    console.error('Error fetching recurring tasks:', error);
    res.status(500).json({ error: 'Failed to fetch recurring tasks' });
  }
});

// Force immediate generation for a specific task
router.post('/tasks/:id/force-generate', async (req, res) => {
  try {
    const { id } = req.params;
    
    // Get the task
    const [tasks] = await req.companyPool.execute(
      'SELECT * FROM tasks WHERE id = ?',
      [id]
    );

    if (tasks.length === 0) {
      return res.status(404).json({ error: 'Task not found' });
    }

    const task = tasks[0];
    
    if (!task.is_recurring || task.frequency === 'one_time') {
      return res.status(400).json({ error: 'Task is not recurring' });
    }

    // Use current date for immediate generation
    const nextDueDate = new Date().toISOString().split('T')[0];
    
    // Create next instance
    const [result] = await req.companyPool.execute(
      `INSERT INTO tasks (
        title, description, assignedTo, assignedBy, assignedByName,
        priority, status, dueDate, frequency, is_recurring, parent_task_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        task.title,
        task.description,
        task.assignedTo,
        task.assignedBy,
        task.assignedByName,
        task.priority,
        'pending',
        nextDueDate,
        task.frequency,
        true,
        task.parent_task_id || task.id
      ]
    );

    // Update parent's next occurrence
    const newNextOccurrence = calculateNextOccurrence(task.frequency, nextDueDate);
    await req.companyPool.execute(
      'UPDATE tasks SET next_occurrence = ? WHERE id = ?',
      [newNextOccurrence, task.id]
    );

    res.json({
      message: 'Task instance generated immediately',
      newTaskId: result.insertId,
      dueDate: nextDueDate,
      nextOccurrence: newNextOccurrence
    });

  } catch (error) {
    console.error('Error forcing task generation:', error);
    res.status(500).json({ error: 'Failed to generate task instance' });
  }
});

// Fix task date to today
router.put('/tasks/:id/fix-date', async (req, res) => {
  try {
    const { id } = req.params;
    const today = new Date().toISOString().split('T')[0];
    
    await req.companyPool.execute(
      'UPDATE tasks SET dueDate = ?, next_occurrence = ? WHERE id = ?',
      [today, today, id]
    );
    
    res.json({ 
      message: 'Task date updated to today',
      taskId: id,
      newDueDate: today
    });
    
  } catch (error) {
    console.error('Error fixing task date:', error);
    res.status(500).json({ error: 'Failed to update task date' });
  }
});

// Test frequency endpoint
router.post('/test-frequency', validateTaskFrequency, (req, res) => {
  const { frequency } = req.body;
  
  res.json({
    message: 'Frequency value is valid',
    frequency: frequency,
    isRecurring: frequency !== 'one_time',
    nextOccurrence: calculateNextOccurrence(frequency)
  });
});


// Add these routes to back/routes/api.js after the existing routes

// User task assignment - get assignable users
router.get('/user-tasks/assignable-users', async (req, res) => {
  try {
    const currentUserId = req.user.id;
    
    console.log('👥 Fetching assignable users for:', currentUserId);

    // Get all active users except the current user
    const [users] = await req.companyPool.execute(`
      SELECT id, user_id, name, email, role, status 
      FROM users 
      WHERE status = 'active' AND id != ?
      ORDER BY name ASC
    `, [currentUserId]);

    console.log(`✅ Found ${users.length} assignable users`);

    res.json({
      success: true,
      users: users
    });

  } catch (error) {
    console.error('❌ Error fetching assignable users:', error);
    res.status(500).json({ 
      success: false,
      error: 'Failed to fetch assignable users',
      details: error.message 
    });
  }
});

// User task assignment - assign task to another user
router.post('/user-tasks/assign', async (req, res) => {
  try {
    const { title, description, assignedTo, priority = 'medium', dueDate } = req.body;
    const assignedBy = req.user.id;
    const assignedByName = req.user.name;

    console.log('📝 User task assignment request:', {
      title, assignedTo, assignedBy, assignedByName, dueDate
    });

    // Validate required fields
    if (!title || !description || !assignedTo || !dueDate) {
      return res.status(400).json({ 
        success: false,
        error: 'Missing required fields: title, description, assignedTo, dueDate' 
      });
    }

    // Check if assigned user exists and is active
    const [assignedUsers] = await req.companyPool.execute(
      'SELECT id, name FROM users WHERE id = ? AND status = "active"',
      [assignedTo]
    );

    if (assignedUsers.length === 0) {
      return res.status(400).json({ 
        success: false,
        error: 'Invalid user assigned to or user is inactive' 
      });
    }

    const assignedUserName = assignedUsers[0].name;

    // Insert the user-assigned task
    const [result] = await req.companyPool.execute(
      `INSERT INTO tasks (
        title, description, assignedTo, assignedBy, assignedByName,
        priority, status, dueDate, frequency, is_recurring, created_by_user
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        title,
        description,
        assignedTo,
        assignedBy,
        assignedByName,
        priority,
        'pending',
        dueDate,
        'one_time',
        false,
        true // Flag to indicate this was created by a user (not admin)
      ]
    );

    console.log(`✅ Task assigned successfully by user ${assignedByName} to ${assignedUserName}`);

    res.status(201).json({
      success: true,
      message: 'Task assigned successfully',
      taskId: result.insertId,
      assignedTo: assignedUserName
    });

  } catch (error) {
    console.error('❌ Error assigning user task:', error);
    res.status(500).json({ 
      success: false,
      error: 'Failed to assign task',
      details: error.message 
    });
  }
});

// Get tasks assigned by current user
router.get('/user-tasks/assigned-by-me', async (req, res) => {
  try {
    const assignedBy = req.user.id;
    
    console.log(`📋 Fetching tasks assigned by user: ${assignedBy}`);

    // Get tasks assigned by this user
    const [tasks] = await req.companyPool.execute(`
      SELECT t.*, u.name as assignedUserName, u2.name as assignedByUserName
      FROM tasks t 
      LEFT JOIN users u ON t.assignedTo = u.id 
      LEFT JOIN users u2 ON t.assignedBy = u2.id 
      WHERE t.assignedBy = ? AND t.created_by_user = true
      ORDER BY t.createdAt DESC
    `, [assignedBy]);

    console.log(`✅ Found ${tasks.length} tasks assigned by user`);

    res.json({
      success: true,
      tasks: tasks
    });

  } catch (error) {
    console.error('❌ Error fetching user-assigned tasks:', error);
    res.status(500).json({ 
      success: false,
      error: 'Failed to fetch assigned tasks',
      details: error.message 
    });
  }
});

// Get tasks assigned to current user by other users
// router.get('/user-tasks/assigned-to-me', async (req, res) => {
//   try {
//     const assignedTo = req.user.id;
    
//     console.log(`📋 Fetching tasks assigned to user: ${assignedTo}`);

//     // Get tasks assigned to this user by other users (not admin/system)
//     const [tasks] = await req.companyPool.execute(`
//       SELECT t.*, u.name as assignedUserName, u2.name as assignedByUserName
//       FROM tasks t 
//       LEFT JOIN users u ON t.assignedTo = u.id 
//       LEFT JOIN users u2 ON t.assignedBy = u2.id 
//       WHERE t.assignedTo = ? AND t.created_by_user = true
//       ORDER BY t.createdAt DESC
//     `, [assignedTo]);

//     console.log(`✅ Found ${tasks.length} tasks assigned to user by other users`);

//     res.json({
//       success: true,
//       tasks: tasks
//     });

//   } catch (error) {
//     console.error('❌ Error fetching tasks assigned to user:', error);
//     res.status(500).json({ 
//       success: false,
//       error: 'Failed to fetch assigned tasks',
//       details: error.message 
//     });
//   }
// });

// Get all users
// Get all users - FIXED: Remove status filter to show ALL users
router.get('/users', async (req, res) => {
  try {
    console.log('📋 Fetching ALL users (active + inactive)...');
    
    const [users] = await req.companyPool.execute(`
      SELECT id, user_id, name, email, mobile, role, status, permissions,
             profile_photo_url, pan_card_url, aadhar_card_url,
             pan_card_number, aadhar_card_number, documents_updated_at,
             createdAt 
      FROM users 
      ORDER BY name ASC
    `);
    
    console.log(`✅ Found ${users.length} total users (active + inactive)`);
    
    // Log the status breakdown for debugging
    const activeUsers = users.filter(u => u.status === 'active').length;
    const inactiveUsers = users.filter(u => u.status === 'inactive').length;
    console.log(`📊 Status breakdown: ${activeUsers} active, ${inactiveUsers} inactive`);
    
    res.json(users);
  } catch (error) {
    console.error('❌ Error fetching users:', error);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

// Get user by ID
router.get('/users/:id', async (req, res) => {
  try {
    const { id } = req.params;
    console.log(`📋 Fetching user: ${id}`);
    
    const [users] = await req.companyPool.execute(
      `SELECT id, user_id, name, email, mobile, role, status, permissions,
              profile_photo_url, pan_card_url, aadhar_card_url,
              pan_card_number, aadhar_card_number, documents_updated_at,
              createdAt 
       FROM users WHERE id = ?`,
      [id]
    );
    
    if (users.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    res.json(users[0]);
  } catch (error) {
    console.error('❌ Error fetching user:', error);
    res.status(500).json({ error: 'Failed to fetch user' });
  }
});




// Update user status
router.put('/users/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    console.log(`🔄 Updating user ${id} status to: ${status}`);

    if (!status || !['active', 'inactive'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status value. Must be "active" or "inactive"' });
    }

    // First, check if user exists
    const [users] = await req.companyPool.execute(
      'SELECT id, name FROM users WHERE id = ?',
      [id]
    );

    if (users.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    const user = users[0];
    console.log(`📋 Updating user: ${user.name} (ID: ${user.id})`);

    // Update user status in database
    await req.companyPool.execute(
      'UPDATE users SET status = ?, updatedAt = NOW() WHERE id = ?',
      [status, id]
    );

    console.log(`✅ User ${user.name} status updated to: ${status}`);
    res.json({ 
      message: 'User status updated successfully',
      userId: id,
      userName: user.name,
      newStatus: status
    });
  } catch (error) {
    console.error('❌ Error updating user status:', error);
    res.status(500).json({ 
      error: 'Failed to update user status: ' + error.message,
      sqlMessage: error.sqlMessage,
      code: error.code
    });
  }
});


// Update user permissions
router.put('/users/:id/permissions', async (req, res) => {
  try {
    const { id } = req.params;
    const { permissions } = req.body;
    
    console.log(`🔐 Updating permissions for user: ${id}`, permissions);
    
    await req.companyPool.execute(
      'UPDATE users SET permissions = ? WHERE id = ?',
      [JSON.stringify(permissions), id]
    );
    
    console.log(`✅ Permissions updated for user: ${id}`);
    res.json({ message: 'Permissions updated successfully' });
  } catch (error) {
    console.error('❌ Error updating permissions:', error);
    res.status(500).json({ error: 'Failed to update permissions' });
  }
});

// MIS endpoints
router.get('/mis-entries', async (req, res) => {
  try {
    const [entries] = await req.companyPool.execute(`
      SELECT * FROM mis_entries ORDER BY date DESC
    `);
    res.json(entries);
  } catch (error) {
    console.error('Error fetching MIS entries:', error);
    res.status(500).json({ error: 'Failed to fetch MIS entries' });
  }
});

router.get('/mis-entries/user/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    const [entries] = await req.companyPool.execute(
      'SELECT * FROM mis_entries WHERE userId = ? ORDER BY date DESC',
      [userId]
    );
    res.json(entries);
  } catch (error) {
    console.error('Error fetching user MIS entries:', error);
    res.status(500).json({ error: 'Failed to fetch user MIS entries' });
  }
});

router.post('/mis-entries', async (req, res) => {
  try {
    const { userId, userName, date, services, description, achievements, challenges, hoursWorked, clientNames, serviceTypes, workDescriptions, durations } = req.body;
    
    const [result] = await req.companyPool.execute(
      `INSERT INTO mis_entries 
       (userId, userName, date, services, description, achievements, challenges, hoursWorked, clientNames, serviceTypes, workDescriptions, durations) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, userName, date, services, description, achievements, challenges, hoursWorked, 
       JSON.stringify(clientNames), JSON.stringify(serviceTypes), JSON.stringify(workDescriptions), JSON.stringify(durations)]
    );
    
    res.json({ id: result.insertId, message: 'MIS entry created successfully' });
  } catch (error) {
    console.error('Error creating MIS entry:', error);
    res.status(500).json({ error: 'Failed to create MIS entry' });
  }
});

// Leave endpoints
router.get('/leave-entries', async (req, res) => {
  try {
    const [entries] = await req.companyPool.execute(`
      SELECT * FROM leave_entries ORDER BY createdAt DESC
    `);
    res.json(entries);
  } catch (error) {
    console.error('Error fetching leave entries:', error);
    res.status(500).json({ error: 'Failed to fetch leave entries' });
  }
});

router.get('/leave-entries/user/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    const [entries] = await req.companyPool.execute(
      'SELECT * FROM leave_entries WHERE userId = ? ORDER BY createdAt DESC',
      [userId]
    );
    res.json(entries);
  } catch (error) {
    console.error('Error fetching user leave entries:', error);
    res.status(500).json({ error: 'Failed to fetch user leave entries' });
  }
});

router.post('/leave-entries', async (req, res) => {
  try {
    const { userId, userName, leaveType, startDate, endDate, reason, leaveDays, status = 'pending' } = req.body;
    
    const [result] = await req.companyPool.execute(
      `INSERT INTO leave_entries 
       (userId, userName, leaveType, startDate, endDate, reason, leaveDays, status) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, userName, leaveType, startDate, endDate, reason, leaveDays, status]
    );
    
    res.json({ id: result.insertId, message: 'Leave entry created successfully' });
  } catch (error) {
    console.error('Error creating leave entry:', error);
    res.status(500).json({ error: 'Failed to create leave entry' });
  }
});

router.put('/leave-entries/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const { status, approvedBy, comments } = req.body;
    
    await req.companyPool.execute(
      'UPDATE leave_entries SET status = ?, approvedBy = ?, approvedAt = CURRENT_TIMESTAMP, comments = ? WHERE id = ?',
      [status, approvedBy, comments, id]
    );
    
    res.json({ message: 'Leave status updated successfully' });
  } catch (error) {
    console.error('Error updating leave status:', error);
    res.status(500).json({ error: 'Failed to update leave status' });
  }
});

export default router;