import mongoose from 'mongoose';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';
import readline from 'readline';

dotenv.config();

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

const question = (query) => new Promise((resolve) => rl.question(query, resolve));

const updateUserPassword = async () => {
  try {
    console.log('🔄 Connecting to MongoDB...');
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/elms_enterprise');
    console.log('✅ Connected to MongoDB\n');

    // Get all users to show list
    const allUsers = await User.find({ isDeleted: { $ne: true } });
    
    console.log('📋 Available Users:');
    console.log('='.repeat(60));
    allUsers.forEach((user, index) => {
      console.log(`${index + 1}. ${user.employeeId} - ${user.firstName} ${user.lastName} (${user.email})`);
    });
    console.log('='.repeat(60) + '\n');

    const employeeId = await question('Enter Employee ID: ');
    
    const user = await User.findOne({ employeeId: employeeId.trim() });
    
    if (!user) {
      console.log(`❌ User with Employee ID "${employeeId}" not found!`);
      rl.close();
      process.exit(1);
    }

    console.log(`\n✅ Found user: ${user.firstName} ${user.lastName} (${user.email})`);
    
    const newPassword = await question('\nEnter the REAL password for this user: ');

    if (!newPassword || newPassword.trim().length < 3) {
      console.log('❌ Password too short!');
      rl.close();
      process.exit(1);
    }

    // Hash the password
    const hashedPassword = await bcrypt.hash(newPassword.trim(), 12);
    
    // Update both hashed and plain password
    await User.updateOne(
      { _id: user._id },
      { 
        $set: { 
          password: hashedPassword,
          plainPassword: newPassword.trim()
        } 
      }
    );

    console.log('\n' + '='.repeat(60));
    console.log('✅ Password Updated Successfully!');
    console.log('='.repeat(60));
    console.log(`Employee ID: ${user.employeeId}`);
    console.log(`Name: ${user.firstName} ${user.lastName}`);
    console.log(`Email: ${user.email}`);
    console.log(`New Password (plain text): ${newPassword.trim()}`);
    console.log('='.repeat(60) + '\n');

    const continueUpdate = await question('Update another user? (y/n): ');
    
    rl.close();
    
    if (continueUpdate.toLowerCase() === 'y') {
      // Restart the process
      await updateUserPassword();
    } else {
      console.log('\n✅ All done!');
      process.exit(0);
    }

  } catch (error) {
    console.error('❌ Error:', error.message);
    rl.close();
    process.exit(1);
  }
};

updateUserPassword();
