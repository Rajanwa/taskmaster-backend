// back/services/taskScheduler.js - COMPLETE UPDATED VERSION WITH DAILY REPORTS
import cron from 'node-cron';
import mysql from 'mysql2/promise';
import { misReminderService } from './misReminderService.js';
import { misReportService } from './misReportService.js';

class TaskScheduler {
  constructor() {
    this.isRunning = false;
    this.connectionPools = new Map();
    this.cronJobs = []; // Track all cron jobs for cleanup
  }

  // Get or create connection pool for a database
  getConnectionPool(databaseName) {
    if (this.connectionPools.has(databaseName)) {
      return this.connectionPools.get(databaseName);
    }

    const pool = mysql.createPool({
      host: '192.168.1.171',
      user: 'SRA',
      password: '123',
      
      database: databaseName,
      waitForConnections: true,
      connectionLimit: 5,
      queueLimit: 0
    });

    this.connectionPools.set(databaseName, pool);
    return pool;
  }

  // Schedule recurring task generation
  scheduleRecurringTaskGeneration() {
    console.log('⏰ Scheduling recurring task generation...');

    // Schedule for minutely tasks - every minute
    const minutelyJob = cron.schedule('* * * * *', async () => {
      console.log('🕒 Running minutely task generation...');
      await this.generateRecurringTasks('minutely');
    });
    this.cronJobs.push(minutelyJob);

    // Schedule for hourly tasks - every hour at minute 0
    const hourlyJob = cron.schedule('0 * * * *', async () => {
      console.log('🕐 Running hourly task generation...');
      await this.generateRecurringTasks('hourly');
    });
    this.cronJobs.push(hourlyJob);

    // Schedule for daily tasks - every day at 00:01
    const dailyJob = cron.schedule('1 0 * * *', async () => {
      console.log('📅 Running daily task generation...');
      await this.generateRecurringTasks('daily');
    });
    this.cronJobs.push(dailyJob);

    // Schedule for weekly tasks - every Monday at 00:02
    const weeklyJob = cron.schedule('2 0 * * 1', async () => {
      console.log('📅 Running weekly task generation...');
      await this.generateRecurringTasks('weekly');
    });
    this.cronJobs.push(weeklyJob);

    // Schedule for monthly tasks - 1st of every month at 00:03
    const monthlyJob = cron.schedule('3 0 1 * *', async () => {
      console.log('📅 Running monthly task generation...');
      await this.generateRecurringTasks('monthly');
    });
    this.cronJobs.push(monthlyJob);

    // Schedule for half-yearly tasks - every 6 months on 1st at 00:04
    const halfYearlyJob = cron.schedule('4 0 1 */6 *', async () => {
      console.log('📅 Running half-yearly task generation...');
      await this.generateRecurringTasks('half_year');
    });
    this.cronJobs.push(halfYearlyJob);

    // Schedule for yearly tasks - every year on Jan 1st at 00:05
    const yearlyJob = cron.schedule('5 0 1 1 *', async () => {
      console.log('📅 Running yearly task generation...');
      await this.generateRecurringTasks('yearly');
    });
    this.cronJobs.push(yearlyJob);

    console.log('✅ Recurring task generation scheduled successfully');
  }

  // Schedule MIS reminders for 06:00 PM (18:00) every day via WhatsApp
  scheduleMISReminders() {
    console.log('⏰ Scheduling MIS WhatsApp reminders...');
    
    // Schedule for 06:00 PM (18:00) every day
    const misReminderJob = cron.schedule('0 18 * * *', async () => {
      const now = new Date();
      console.log(`🕕 ${now.toLocaleString()} - 06:00 PM - Sending WhatsApp MIS reminders...`);
      await this.sendMISReminders();
    }, {
      scheduled: true,
      timezone: "Asia/Kolkata"
    });
    
    this.cronJobs.push(misReminderJob);

    // Calculate next run time for logging
    const now = new Date();
    const nextRun = new Date();
    nextRun.setHours(18, 0, 0, 0);
    if (now > nextRun) {
      nextRun.setDate(nextRun.getDate() + 1);
    }
    
    console.log(`✅ WhatsApp MIS reminders scheduled for 06:00 PM daily`);
    console.log(`⏰ Next MIS reminder at: ${nextRun.toLocaleString()}`);
  }

  // Schedule daily reports for 09:00 PM (21:00) every day
  scheduleDailyReports() {
    console.log('⏰ Scheduling daily MIS reports...');
    
    // Schedule for 09:00 PM (21:00) every day
    const dailyReportJob = cron.schedule('00 21 * * *', async () => {
      const now = new Date();
      console.log(`🕘 ${now.toLocaleString()} - 09:00 PM - Sending daily MIS reports...`);
      await this.sendDailyReports();
    }, {
      scheduled: true,
      timezone: "Asia/Kolkata"
    });
    
    this.cronJobs.push(dailyReportJob);

    // Calculate next run time for logging
    const now = new Date();
    const nextRun = new Date();
    nextRun.setHours(21, 0, 0, 0); // 9:00 PM
    if (now > nextRun) {
      nextRun.setDate(nextRun.getDate() + 1);
    }
    
    console.log(`✅ Daily MIS reports scheduled for 09:00 PM daily`);
    console.log(`⏰ Next daily report at: ${nextRun.toLocaleString()}`);
  }

  async generateRecurringTasks(specificFrequency = null) {
    let mainConnection;
    try {
      // Connect to main task_master database to get all companies
      mainConnection = await mysql.createConnection({
      host: '192.168.1.171',
      user: 'SRA',
      password: '123',
      
        database: 'task_master'
      });

      const [companies] = await mainConnection.execute(
        'SELECT DatabaseName FROM company_details WHERE Status = "active"'
      );

      console.log(`🔍 Found ${companies.length} active companies for task generation`);

      // Process tasks for each company
      for (const company of companies) {
        await this.processCompanyTasks(company.DatabaseName, specificFrequency);
      }

      console.log('✅ Completed recurring task generation for all companies');

    } catch (error) {
      console.error('❌ Error in task scheduler main process:', error);
    } finally {
      if (mainConnection) {
        await mainConnection.end();
      }
    }
  }

  async processCompanyTasks(databaseName, specificFrequency = null) {
    let companyConnection;
    try {
      console.log(`🔄 Processing recurring tasks for company: ${databaseName}`);
      if (specificFrequency) {
        console.log(`📊 Specific frequency: ${specificFrequency}`);
      }
      
      // Get connection pool for this company database
      const pool = this.getConnectionPool(databaseName);
      companyConnection = await pool.getConnection();

      const currentDate = new Date();
      const currentDateString = currentDate.toISOString().split('T')[0];
      
      console.log(`📅 Current date: ${currentDateString}`);

      // Build frequency filter
      let frequencyFilter = '';
      let params = [];
      
      if (specificFrequency) {
        frequencyFilter = 'AND frequency = ?';
        params.push(specificFrequency);
      }

      // Find ALL active parent recurring tasks
      const [parentTasks] = await companyConnection.execute(`
        SELECT 
          id, 
          title, 
          description, 
          assignedTo, 
          assignedBy, 
          assignedByName,
          priority, 
          status, 
          dueDate, 
          frequency, 
          next_occurrence,
          is_recurring,
          parent_task_id
        FROM tasks 
        WHERE is_recurring = true 
          AND parent_task_id = id
          AND status != 'completed'
          ${frequencyFilter}
        ORDER BY frequency, next_occurrence
      `, params);

      console.log(`📋 Found ${parentTasks.length} parent recurring tasks to process in ${databaseName}`);

      let generatedCount = 0;
      let skippedCount = 0;

      for (const parentTask of parentTasks) {
        const result = await this.processParentTask(
          companyConnection, 
          parentTask, 
          currentDateString
        );
        if (result.generated) {
          generatedCount++;
        } else {
          skippedCount++;
        }
      }

      if (generatedCount > 0 || skippedCount > 0) {
        console.log(`📊 ${databaseName}: Generated ${generatedCount} new instances, skipped ${skippedCount}`);
      }

    } catch (error) {
      console.error(`❌ Error processing tasks for ${databaseName}:`, error);
    } finally {
      if (companyConnection) {
        companyConnection.release();
      }
    }
  }

  async processParentTask(connection, parentTask, currentDateString) {
    try {
      console.log(`\n🔄 Processing parent task ${parentTask.id}: "${parentTask.title}" (${parentTask.frequency})`);

      // Check if we should generate an instance
      const shouldGenerate = await this.shouldGenerateInstance(
        connection, 
        parentTask, 
        currentDateString
      );
      
      if (!shouldGenerate) {
        console.log(`⏭️  Skipping parent task ${parentTask.id} - no instance needed at this time`);
        return { generated: false, reason: 'not_due' };
      }

      // Generate new task instance
      const instanceId = await this.generateTaskInstance(connection, parentTask, currentDateString);
      
      if (instanceId) {
        console.log(`✅ Successfully generated instance ${instanceId} for parent task ${parentTask.id}`);
        return { generated: true, instanceId };
      }

      return { generated: false, reason: 'generation_failed' };

    } catch (error) {
      console.error(`❌ Error processing parent task ${parentTask.id}:`, error);
      return { generated: false, reason: 'error', error };
    }
  }

  async shouldGenerateInstance(connection, parentTask, currentDateString) {
    const { frequency, id } = parentTask;

    console.log(`🔍 Checking if should generate for task ${id} (${frequency})`);

    // For minutely and hourly tasks, ALWAYS generate (no time window checks)
    if (frequency === 'minutely' || frequency === 'hourly') {
      console.log(`🎯 ${frequency} task - CONTINUOUS GENERATION - ALWAYS GENERATE`);
      return true;
    }

    // For date-based tasks (daily, weekly, monthly, etc.), use normal logic
    return await this.shouldGenerateDateBased(connection, parentTask, currentDateString);
  }

  async shouldGenerateDateBased(connection, parentTask, currentDateString) {
    const { frequency, next_occurrence, dueDate, id } = parentTask;

    // Check if this is a new recurring task with no instances yet
    const [existingInstances] = await connection.execute(
      `SELECT id FROM tasks WHERE parent_task_id = ? AND id != ?`,
      [id, id]
    );

    // If no instances exist yet, generate the first one immediately
    if (existingInstances.length === 0) {
      console.log(`🎯 First instance needed for new recurring task ${id}`);
      return true;
    }

    // For date-based tasks, check next_occurrence
    const targetDate = next_occurrence || dueDate;
    if (!targetDate) {
      console.log(`⚠️  No target date found for task ${id}, using current date`);
      return true;
    }
    
    const shouldGenerate = targetDate <= currentDateString;
    console.log(`📅 ${frequency} date-based check: ${shouldGenerate ? 'GENERATE' : 'SKIP'} (target: ${targetDate}, current: ${currentDateString})`);
    
    return shouldGenerate;
  }

  async generateTaskInstance(connection, parentTask, currentDateString) {
    try {
      const {
        id: parentId,
        title,
        description,
        assignedTo,
        assignedBy,
        assignedByName,
        priority,
        frequency
      } = parentTask;

      // Calculate next occurrence date
      let instanceDueDate = this.calculateNextOccurrence(frequency, currentDateString);
      
      console.log(`📅 Creating instance for parent ${parentId} with due date: ${instanceDueDate}`);

      // Create new task instance
      const [result] = await connection.execute(
        `INSERT INTO tasks (
          title, description, assignedTo, assignedBy, assignedByName,
          priority, status, dueDate, frequency, is_recurring, parent_task_id,
          createdAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
        [
          title,
          description,
          assignedTo,
          assignedBy,
          assignedByName,
          priority,
          'pending',
          instanceDueDate,
          frequency,
          true,
          parentId
        ]
      );

      // Update parent task's next_occurrence
      const nextNextOccurrence = this.calculateNextOccurrence(frequency, instanceDueDate);
      await connection.execute(
        'UPDATE tasks SET next_occurrence = ? WHERE id = ?',
        [nextNextOccurrence, parentId]
      );

      console.log(`✅ Created task instance ${result.insertId} for parent ${parentId}, next occurrence: ${nextNextOccurrence}`);
      return result.insertId;

    } catch (error) {
      console.error(`❌ Error generating task instance for parent ${parentTask.id}:`, error);
      throw error;
    }
  }

  // Calculate next occurrence based on frequency
  calculateNextOccurrence(frequency, currentDate = new Date()) {
    const date = new Date(currentDate);
    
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
  }

  // Send MIS reminders via WhatsApp
  async sendMISReminders() {
    const startTime = Date.now();
    console.log(`🕕 ${new Date().toLocaleString()} - Starting WhatsApp MIS reminder process...`);
    
    try {
      const result = await misReminderService.sendMISReminders();
      
      const duration = Date.now() - startTime;
      
      if (result.success) {
        console.log(`✅ WhatsApp MIS reminders completed in ${duration}ms`);
        console.log(`📊 Companies processed: ${result.companiesProcessed || 0}`);
        console.log(`👤 Users notified: ${result.usersNotified || 0}`);
        console.log(`📱 WhatsApp reminders attempted: ${result.remindersAttempted || 0}`);
      } else {
        console.error(`❌ WhatsApp MIS reminders failed after ${duration}ms:`, result.error);
      }
      
      return result;
    } catch (error) {
      console.error('❌ Error sending WhatsApp MIS reminders:', error);
      return { success: false, error: error.message };
    }
  }

  // Send daily reports via WhatsApp
  async sendDailyReports() {
    const startTime = Date.now();
    console.log(`🕘 ${new Date().toLocaleString()} - Starting daily MIS report distribution...`);
    
    try {
      const result = await misReportService.sendDailyReports();
      
      const duration = Date.now() - startTime;
      
      if (result.success) {
        console.log(`✅ Daily MIS reports completed in ${duration}ms`);
        console.log(`📊 Companies processed: ${result.companiesProcessed || 0}`);
        console.log(`✅ Successful companies: ${result.successfulCompanies || 0}`);
        console.log(`📊 Report type: ${result.type || 'daily_summary'}`);
      } else {
        console.error(`❌ Daily MIS reports failed after ${duration}ms:`, result.error);
      }
      
      return result;
    } catch (error) {
      console.error('❌ Error sending daily MIS reports:', error);
      return { success: false, error: error.message };
    }
  }

  // Start the scheduler
  start() {
    if (this.isRunning) {
      console.log('✅ Task scheduler is already running');
      return;
    }

    this.isRunning = true;
    console.log('🚀 Starting Task Scheduler...');
    
    // Start recurring task generation
    this.scheduleRecurringTaskGeneration();
    
    // Start WhatsApp MIS reminders at 06:00 PM
    this.scheduleMISReminders();
    
    // Start daily reports at 09:00 PM
    this.scheduleDailyReports();
    
    console.log('✅ Task Scheduler started successfully');
    console.log('📅 Recurring tasks: Minutely, Hourly, Daily, Weekly, Monthly, Half-yearly, Yearly');
    console.log('📱 WhatsApp MIS reminders: 06:00 PM daily');
    console.log('📊 Daily MIS reports: 09:00 PM daily');
    
    this.testCronScheduling();
  }

  // Test that cron scheduling is working
  testCronScheduling() {
    console.log('🧪 Testing cron scheduling...');
    
    // Test immediate execution with a test job
    const testJob = cron.schedule('* * * * *', () => {
      console.log('✅ Cron is working! Test job executed at:', new Date().toLocaleString());
      testJob.stop(); // Stop after first execution
    }, { scheduled: true, timezone: "Asia/Kolkata" });
    
    this.cronJobs.push(testJob);
  }

  // Stop the scheduler
  stop() {
    if (!this.isRunning) {
      console.log('ℹ️  Task scheduler is already stopped');
      return;
    }

    this.isRunning = false;
    
    // Stop all cron jobs
    this.cronJobs.forEach(job => {
      job.stop();
    });
    this.cronJobs = [];
    
    // Close all connection pools
    this.connectionPools.forEach((pool, databaseName) => {
      pool.end().then(() => {
        console.log(`✅ Closed connection pool for: ${databaseName}`);
      }).catch(error => {
        console.error(`❌ Error closing pool for ${databaseName}:`, error);
      });
    });
    
    this.connectionPools.clear();
    console.log('🛑 Task scheduler stopped completely');
  }

  // Manual trigger for testing
  async manualTrigger(specificFrequency = null) {
    console.log(`🔄 Manual trigger: Generating recurring tasks${specificFrequency ? ` for ${specificFrequency}` : ''}`);
    await this.generateRecurringTasks(specificFrequency);
  }

  // Manual MIS reminder trigger
  async manualMISReminder() {
    console.log('🔄 Manual trigger: Sending WhatsApp MIS reminders');
    return await this.sendMISReminders();
  }

  // Manual daily report trigger
  async manualDailyReport() {
    console.log('🔄 Manual trigger: Sending daily MIS reports');
    return await this.sendDailyReports();
  }

  // Get scheduler status
  getStatus() {
    const now = new Date();
    
    // Calculate next MIS reminder time
    const nextMISReminder = new Date();
    nextMISReminder.setHours(18, 0, 0, 0); // 6:00 PM
    if (now > nextMISReminder) {
      nextMISReminder.setDate(nextMISReminder.getDate() + 1);
    }

    // Calculate next daily report time
    const nextDailyReport = new Date();
    nextDailyReport.setHours(21, 0, 0, 0); // 9:00 PM
    if (now > nextDailyReport) {
      nextDailyReport.setDate(nextDailyReport.getDate() + 1);
    }

    return {
      isRunning: this.isRunning,
      activePools: this.connectionPools.size,
      activeCronJobs: this.cronJobs.length,
      nextMISReminder: nextMISReminder.toISOString(),
      nextDailyReport: nextDailyReport.toISOString(),
      platform: 'whatsapp',
      currentTime: now.toISOString(),
      timestamp: new Date().toISOString()
    };
  }
}

// Create and export singleton instance
export const taskScheduler = new TaskScheduler();

export default taskScheduler;