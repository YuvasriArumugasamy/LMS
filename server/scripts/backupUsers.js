import mongoose from 'mongoose';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { User } from '../models/User.js';

dotenv.config();

const backupUsers = async () => {
  try {
    console.log('🔄 Connecting to MongoDB...');
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/elms_enterprise');
    console.log('✅ Connected to MongoDB\n');

    // Back up profile data only. Never export password hashes or face descriptors.
    const users = await User.find({ isDeleted: { $ne: true } })
      .lean();

    console.log(`📊 Found ${users.length} users to backup\n`);

    if (users.length === 0) {
      console.log('⚠️  No users found to backup!');
      process.exit(0);
    }

    // Create backup directory if it doesn't exist
    const backupDir = path.join(process.cwd(), 'backups');
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }

    // Generate timestamp for filename
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
    const backupFile = path.join(backupDir, `users_backup_${timestamp}.json`);

    // Save to JSON file
    fs.writeFileSync(backupFile, JSON.stringify(users, null, 2), 'utf8');

    console.log('✅ Backup completed successfully!\n');
    console.log('='.repeat(70));
    console.log(`📁 Backup File: ${backupFile}`);
    console.log(`📊 Total Users: ${users.length}`);
    console.log(`📅 Backup Date: ${new Date().toLocaleString()}`);
    console.log('='.repeat(70));

    // Also create a CSV backup for easy viewing
    const csvFile = path.join(backupDir, `users_backup_${timestamp}.csv`);
    
    // CSV headers
    const headers = [
      'Employee ID',
      'First Name',
      'Last Name',
      'Email',
      'Username',
      'Phone',
      'Role',
      'Status',
      'Department',
      'Designation',
      'Employment Type',
      'Joining Date',
      'Gender',
      'Date of Birth'
    ];

    // Create CSV content
    let csvContent = headers.join(',') + '\n';
    
    users.forEach(user => {
      const row = [
        user.employeeId || '',
        user.firstName || '',
        user.lastName || '',
        user.email || '',
        user.username || '',
        user.phone || '',
        user.role || '',
        user.status || '',
        user.department || '',
        user.designation || '',
        user.employmentType || '',
        user.joiningDate ? new Date(user.joiningDate).toLocaleDateString() : '',
        user.gender || '',
        user.dateOfBirth ? new Date(user.dateOfBirth).toLocaleDateString() : ''
      ].map(field => `"${String(field).replace(/"/g, '""')}"`); // Escape quotes in CSV
      
      csvContent += row.join(',') + '\n';
    });

    fs.writeFileSync(csvFile, csvContent, 'utf8');

    console.log(`\n📄 CSV File: ${csvFile}`);
    console.log('\n✅ Both JSON and CSV backups created!');
    console.log('\n⚠️  SECURITY WARNING:');
    console.log('   Keep them secure and DO NOT share publicly!');
    console.log('='.repeat(70) + '\n');

    // Show sample of first 3 users
    console.log('📋 Sample Data (First 3 Users):');
    console.log('='.repeat(70));
    users.slice(0, 3).forEach((user, index) => {
      console.log(`\n${index + 1}. ${user.firstName} ${user.lastName}`);
      console.log(`   Employee ID: ${user.employeeId}`);
      console.log(`   Email: ${user.email}`);
      console.log(`   Role: ${user.role}`);
    });
    console.log('\n' + '='.repeat(70) + '\n');

    process.exit(0);
  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  }
};

backupUsers();
