import mongoose from 'mongoose';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';

dotenv.config();

const resetAllPasswordsWithPlainText = async () => {
  try {
    console.log('🔄 Connecting to MongoDB...');
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/elms_enterprise');
    console.log('✅ Connected to MongoDB');

    // Get all users
    const users = await User.find({ isDeleted: { $ne: true } }).select('+password');

    console.log(`\n📊 Found ${users.length} users`);

    if (users.length === 0) {
      console.log('❌ No users found!');
      process.exit(0);
    }

    // Set a common temporary password (users should change it later)
    const temporaryPassword = 'TempPass@2024';

    console.log('\n⚠️  Setting temporary password for all users...');
    console.log(`🔑 Temporary Password: ${temporaryPassword}\n`);

    let updated = 0;
    const userList = [];

    for (const user of users) {
      // Hash the new password
      const hashedPassword = await bcrypt.hash(temporaryPassword, 12);
      
      // Update both hashed and plain password directly (bypass pre-save hook)
      await User.updateOne(
        { _id: user._id },
        { 
          $set: { 
            password: hashedPassword,
            plainPassword: temporaryPassword
          } 
        }
      );
      
      updated++;
      userList.push({
        employeeId: user.employeeId,
        email: user.email,
        name: `${user.firstName} ${user.lastName}`,
        password: temporaryPassword
      });
      
      console.log(`✓ Updated: ${user.employeeId} - ${user.email}`);
    }

    console.log(`\n✅ Successfully updated ${updated} users!`);
    console.log('\n' + '='.repeat(80));
    console.log('📋 ALL USERS - LOGIN CREDENTIALS');
    console.log('='.repeat(80));
    
    userList.forEach((u, index) => {
      console.log(`\n${index + 1}. ${u.name}`);
      console.log(`   Employee ID: ${u.employeeId}`);
      console.log(`   Email: ${u.email}`);
      console.log(`   Password: ${u.password}`);
    });
    
    console.log('\n' + '='.repeat(80));
    console.log('\n⚠️  IMPORTANT NOTES:');
    console.log('1. All users now have the SAME temporary password');
    console.log('2. Plain passwords are now stored in database');
    console.log('3. Users should change their passwords after first login');
    console.log('4. Future password changes will automatically save plain text');
    console.log('='.repeat(80) + '\n');
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  }
};

resetAllPasswordsWithPlainText();
